/* Start: the first minute.

   One choice (split 100 HNT evenly, or plan it), then the same comparison on
   fourteen past dates, one switch from a fixed $2 token to recorded prices,
   one switch from a plan sized for $2 to a plan sized for the last known
   price, one step forward to day 21, and one site's cash ledger.

   WHERE THE NUMBERS COME FROM
   - Every comparison figure is read from evidence.json (tools/build_evidence.py
     writes it). Nothing is retyped here. Each figure on the page carries a
     data-field attribute naming the field it shows, and tests/start.test.js
     checks every one of them against the file.
   - The board and the ledger use one teaching board from rounds.json. Only the
     14 visible days are ever copied out of it (see teaching() below). Days 15
     to 21 are hidden until a forecast is locked, and this screen never reads
     them.
   - The ledger is Signal.runSite, the same daily step as every other ledger.
     The planned grants are SignalPlanner.solve, the same solver as the
     Funding lab, with left-over HNT spread the way the research candidate
     spreads it.

   THREE SETS OF DATES, NEVER MIXED
     15 dates were studied. 14 have a recorded price for every day (the matched
     set: both price views use exactly these). 7 can be followed to day 21.
     Every total names its own set.

   WHAT THE VISITOR'S CHOICE CHANGES
     The wording ("your plan" or "the plan"). Never a number.

   THE THIRD ACT IS A FOLLOW-UP, AND SAYS SO
     The plan sized for the last known price comes from one exploratory run
     (evidence.json, `sizing`). It exists at recorded prices and through day 14
     only. Wherever it is shown, what it cost, what was assumed and what was
     not measured are on the screen with it.

   STORAGE: none. The whole state is four public link parameters
   (pick, price, size, day). */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const S = node ? require('./engine.js') : root.Signal;
  const P = node ? require('./planner.js') : root.SignalPlanner;

  const SCHEMA = 'deflate-evidence-1';
  const BONES = 1e8, LATE = 21;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ISO = /^\d{4}-\d\d-\d\d$/;
  const sum = a => a.reduce((x, y) => x + y, 0);
  const fin = v => typeof v === 'number' && Number.isFinite(v);

  // ------------------------------------------------------------ words and numbers

  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
  const num = (v, n = 0) => v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n});
  // A signed figure with a real minus sign. A value that rounds to zero has no sign.
  function signed(v, n = 0) {
    const text = num(Math.abs(v), n);
    return (Number(text.replace(/,/g, '')) === 0 ? '' : v > 0 ? '+' : '−') + text;
  }
  const usd = v => (v < 0 ? '−' : '') + '$' + num(Math.abs(v), 2);
  const token = v => '$' + (Number.isInteger(v) ? v : num(v, 2));           // "$2"
  const day = iso => MONTHS[Number(iso.slice(5, 7)) - 1] + ' ' + Number(iso.slice(8, 10));   // "Feb 9"
  const year = iso => iso.slice(0, 4);
  // "Sep 7 to 20, 2026", "Feb 9 to Sep 6, 2026" or "Dec 5, 2025 to Oct 4, 2026".
  const span = (a, b) => day(a) + (year(a) === year(b) ? '' : ', ' + year(a)) + ' to ' + (a.slice(0, 7) === b.slice(0, 7) ? Number(b.slice(8, 10)) : day(b)) + ', ' + year(b);
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  // A figure that shows one field of evidence.json, and says which.
  const fig = (text, field) => '<span data-field="' + field + '">' + text + '</span>';

  // ------------------------------------------------------------ link parameters

  // Public scenario parameters. Anything else in the link is ignored. A known
  // key with a value that is not on its list falls back to the default, and
  // the screen says so in one line. The raw text is never shown back.
  const PARAMS = Object.freeze({pick: ['even', 'plan'], price: ['fixed', 'recorded'], size: ['two', 'last'], day: ['14', '21']});
  const DEFAULTS = Object.freeze({pick: null, price: 'fixed', size: 'two', day: 14});
  function parse(query) {
    const state = {...DEFAULTS}, bad = [];
    if (typeof query !== 'string' || !query) return {state, bad};
    const seen = new Set();
    for (const part of query.split('&')) {
      const cut = part.indexOf('='), key = cut < 0 ? part : part.slice(0, cut), raw = cut < 0 ? null : part.slice(cut + 1);
      if (!Object.prototype.hasOwnProperty.call(PARAMS, key)) continue;
      // A key given twice is not a clear request. It falls back to the default.
      if (seen.has(key)) { state[key] = DEFAULTS[key]; if (!bad.includes(key)) bad.push(key); continue; }
      seen.add(key);
      if (raw !== null && PARAMS[key].includes(raw)) state[key] = key === 'day' ? Number(raw) : raw;
      else bad.push(key);
    }
    return {state, bad};
  }
  // The one link for a view. Defaults are left out, so the same view always has the same link.
  function link(state) {
    const parts = [];
    if (state.pick) parts.push('pick=' + state.pick);
    if (state.price !== DEFAULTS.price) parts.push('price=' + state.price);
    if (state.size !== DEFAULTS.size) parts.push('size=' + state.size);
    if (state.day !== DEFAULTS.day) parts.push('day=' + state.day);
    return '#start' + (parts.length ? '?' + parts.join('&') : '');
  }
  const DEFAULT_WORDS = {pick: 'no choice yet', price: 'the fixed price', size: 'the plan sized for the fixed price', day: 'day 14'};
  function badNote(bad) {
    if (!bad.length) return '';
    const names = bad.length === 1 ? bad[0] : bad.slice(0, -1).join(', ') + ' and ' + bad[bad.length - 1];
    return bad.length === 1
      ? 'This link has a value for ' + names + ' that this screen does not know. It shows the default instead: ' + DEFAULT_WORDS[bad[0]] + '.'
      : 'This link has values for ' + names + ' that this screen does not know. It shows the defaults instead.';
  }

  // ------------------------------------------------------------ evidence.json

  function fail(code, what) { const e = Error(what); e.code = code; throw e; }
  // A chart axis that holds every value: the smallest of the usual steps that needs at most four intervals.
  function axis(values) {
    const lo = Math.min(0, ...values), hi = Math.max(0, ...values), size = Math.max(hi - lo, 1e-9);
    for (let power = Math.floor(Math.log10(size)) - 1; ; power++) for (const m of [1, 2, 2.5, 5]) {
      const step = m * 10 ** power, min = Math.floor(lo / step), max = Math.ceil(hi / step);
      if (max - min <= 4 && max > min) return {min: min * step, max: max * step, step};
    }
  }
  // Read the aggregate file into the few facts this screen shows. It refuses a
  // file with another schema name, and a file whose rows and totals disagree:
  // an unavailable screen is better than a stale number.
  function facts(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) fail('parse', 'evidence.json is not an object');
    if (e.schema !== SCHEMA) fail('schema', 'evidence.json does not say ' + SCHEMA);
    try {
      const need = (ok, what) => { if (!ok) throw Error(what); };
      const c = e.comparison, d = c.design, t = c.totals;
      need(['budgetHnt', 'sitesPerBoard', 'boardsPerDate', 'fundedDays', 'planningPrice', 'dailyCostUsd', 'feePerGbUsd', 'reserveUsd'].every(k => fin(d[k]) && d[k] > 0), 'the design has a missing number');
      // The ledger at the end runs the app's own model. The file must describe the same one.
      need(d.budgetHnt === S.model.budget && d.fundedDays === S.model.days && d.reserveUsd === S.model.reserve && d.feePerGbUsd === S.model.fee,
        'the design in the file is not the model this app runs');
      need(Number.isInteger(d.budgetHnt / d.sitesPerBoard), 'an even split is not a whole number of HNT');
      const gaps = Array.isArray(e.prices.withoutPrice) ? e.prices.withoutPrice : [];
      const dates = c.dates.map((row, index) => {
        const r = row.recorded, matched = r.state === 'replayed';
        need(ISO.test(row.date) && Array.isArray(row.scored) && row.scored.length === 2 && row.scored.every(v => ISO.test(v)) && fin(row.boards) && fin(row.fixed.diffGb), 'a date row is incomplete');
        need(matched ? [r.diffGb, r.minPrice, r.maxPrice].every(fin) : r.state === 'unavailable', 'a recorded-price row is incomplete');
        return {index, date: row.date, scored: [row.scored[0], row.scored[1]], boards: row.boards, matched, clean: row.cleanFollowUp === true,
          fixed: row.fixed.diffGb, recorded: matched ? r.diffGb : null, minPrice: matched ? r.minPrice : null, maxPrice: matched ? r.maxPrice : null,
          // Why a date has no recorded-price result: the days of its window with no price.
          noPrice: matched ? [] : gaps.filter(g => g >= row.scored[0] && g <= row.scored[1])};
      });
      need(dates.length > 0 && dates.every((x, i) => !i || dates[i - 1].date < x.date), 'the dates are not in order');
      const matched = dates.filter(x => x.matched), late = dates.filter(x => x.clean);
      const near = (stated, mine, rows) => Math.abs(stated - mine) <= 0.005 + rows * 0.0005 + 1e-9;
      const agrees = (stated, key) => stated.dates === matched.length && stated.boards === sum(matched.map(x => x.boards)) &&
        stated.datesAhead === matched.filter(x => x[key] > 0).length && stated.datesBehind === matched.filter(x => x[key] < 0).length &&
        near(stated.diffGb, sum(matched.map(x => x[key])), matched.length);
      need(matched.length > 0 && agrees(t.matchedFixed, 'fixed') && agrees(t.matchedRecorded, 'recorded'), 'the per-date rows and the pooled totals disagree');
      need(t.allFixed.dates === dates.length, 'the count of dates disagrees');
      const k = t.cleanDay21;
      need(Array.isArray(k.dates) && k.dates.length === late.length && late.length > 0 && late.every((x, i) => x.date === k.dates[i]) && late.every(x => x.matched) &&
        k.boards === sum(late.map(x => x.boards)) && near(k.fundedDiffGb, sum(late.map(x => x.fixed)), late.length) &&
        Math.abs(k.fundedDiffGb + k.weekThreeDiffGb - k.netDiffGb) <= 0.0151 &&
        [k.candidateOnlineDay14, k.baselineOnlineDay14, k.candidateOnlineDay21, k.baselineOnlineDay21].every(fin), 'the day-21 subset disagrees with its dates');
      need(fin(e.prices.days) && fin(e.prices.max) && Array.isArray(e.range) && e.range.length === 2 && e.range.every(v => ISO.test(v)), 'the price summary is incomplete');
      need(Array.isArray(e.limits) && e.limits.every(v => typeof v === 'string') && typeof e.kind === 'string', 'the notes are missing');
      const T = 'comparison.totals.';
      // The sizing follow-up. A file without it still gives the first two acts. A file whose follow-up disagrees with itself gives nothing.
      let sizing = null;
      if (e.sizing !== undefined) {
        const z = e.sizing, c2 = z.contrasts.lastPriceVsEqual, a = z.arms;
        need(Array.isArray(z.byDate) && z.byDate.length === matched.length && z.byDate.every((r, i) => r.date === matched[i].date && ISO.test(r.planningDay) && r.planningDay < r.date &&
          fin(r.planningPrice) && r.planningPrice > 0 && fin(r.lastPriceVsEqualGb) && fin(r.twoDollarVsEqualGb) && Math.abs(r.twoDollarVsEqualGb - matched[i].recorded) <= 0.0051),
          'the sizing follow-up is not on the same dates and the same $2 results');
        const vals = z.byDate.map(r => r.lastPriceVsEqualGb);
        need(z.dates === matched.length && c2.dates === matched.length && z.boards === sum(matched.map(x => x.boards)) && c2.datesAhead === vals.filter(v => v > 0).length &&
          c2.datesBehind === vals.filter(v => v < 0).length && near(c2.diffGb, sum(vals), vals.length), 'the sizing follow-up disagrees with its own dates');
        need([a.lastPricePlan.paidPct, a.equal.paidPct, a.lastPricePlan.fundedSites, z.planningPrice.min, z.planningPrice.max].every(fin) &&
          typeof z.assumption === 'string' && typeof z.status === 'string', 'the sizing follow-up is incomplete');
        sizing = {dates: c2.dates, boards: z.boards, diffGb: c2.diffGb, ahead: c2.datesAhead, behind: c2.datesBehind, field: 'sizing.contrasts.lastPriceVsEqual.',
          at: new Map(z.byDate.map((r, i) => [r.date, {row: i, value: r.lastPriceVsEqualGb}])),
          paid: {plan: a.lastPricePlan.paidPct, even: a.equal.paidPct}, funded: a.lastPricePlan.fundedSites, price: {min: z.planningPrice.min, max: z.planningPrice.max},
          assumption: z.assumption, status: z.status, scale: axis([...vals, ...matched.map(x => x.recorded)])};
      }
      return {
        design: {...d}, dates, range: [e.range[0], e.range[1]], limits: [...e.limits], kind: e.kind,
        studied: {dates: t.allFixed.dates, field: T + 'allFixed.dates'},
        // The matched set, under each way of valuing an instalment.
        fixed: {dates: t.matchedFixed.dates, boards: t.matchedFixed.boards, diffGb: t.matchedFixed.diffGb, ahead: t.matchedFixed.datesAhead, behind: t.matchedFixed.datesBehind, field: T + 'matchedFixed.'},
        recorded: {dates: t.matchedRecorded.dates, boards: t.matchedRecorded.boards, diffGb: t.matchedRecorded.diffGb, ahead: t.matchedRecorded.datesAhead, behind: t.matchedRecorded.datesBehind, field: T + 'matchedRecorded.'},
        // The day-21 subset. It exists at the planning price only.
        late: {dates: k.dates.length, list: [...k.dates], boards: k.boards, funded: k.fundedDiffGb, after: k.weekThreeDiffGb, net: k.netDiffGb,
          online: {plan14: k.candidateOnlineDay14, even14: k.baselineOnlineDay14, plan21: k.candidateOnlineDay21, even21: k.baselineOnlineDay21}, field: T + 'cleanDay21.'},
        window: {min: Math.min(...matched.map(x => x.minPrice)), max: Math.max(...matched.map(x => x.maxPrice))},
        prices: {days: e.prices.days, max: e.prices.max},
        scale: axis(matched.flatMap(x => [x.fixed, x.recorded])),
        lateScale: axis([k.fundedDiffGb, k.weekThreeDiffGb, k.netDiffGb]),
        sizing,
      };
    } catch (err) {
      fail('stale', err.message);
    }
  }
  // The recorded price for each of these days, from the network rows. Null if any day has none.
  function recordedPrices(e, dates) {
    const col = e && e.network && Array.isArray(e.network.columns) ? e.network.columns : [];
    const at = col.indexOf('day'), p = col.indexOf('priceUsd');
    if (at < 0 || p < 0 || !Array.isArray(e.network.rows)) return null;
    const byDay = new Map(e.network.rows.map(r => [r[at], r[p]]));
    const out = dates.map(d => byDay.get(d));
    return out.every(v => fin(v) && v >= 0) ? out : null;
  }

  // ------------------------------------------------------------ the teaching board

  // THE ONLY PLACE THIS SCREEN TOUCHES rounds.json. It copies names, IDs and
  // the first 14 days, and nothing after. Every later step works on the copy,
  // so no later step can read a hidden day.
  function teaching(rounds) {
    const n = S.model.days;
    const dates = rounds.dates.slice(0, n);
    const boards = rounds.rounds.map(b => ({name: String(b.name), sites: b.sites.map(s => ({id: String(s.id), name: String(s.name), bytes: s.bytes.slice(0, n)}))}));
    if (dates.length !== n || !dates.every(v => ISO.test(v)) || !boards.length ||
        boards.some(b => !b.sites.length || b.sites.some(s => s.bytes.length !== n || s.bytes.some(v => !Number.isSafeInteger(v) || v < 0))))
      throw Error('rounds.json does not hold ' + n + ' visible days for every site');
    return {dates, boards};
  }
  // THE RULE FOR THE LEDGER. Boards in round order, sites in board order: the
  // first site that stays open for all 14 days at the planning price with its
  // even-split grant, and closes when each instalment is valued at that day's
  // recorded price. Returns null when no site fits.
  function example(teach, design, prices) {
    const grant = design.budgetHnt / design.sitesPerBoard;
    for (let b = 0; b < teach.boards.length; b++) for (let i = 0; i < teach.boards[b].sites.length; i++) {
      const site = teach.boards[b].sites[i];
      if (S.runSite(site.bytes, grant * BONES, design.dailyCostUsd, design.planningPrice, false).closed !== null) continue;
      if (S.runSite(site.bytes, grant * BONES, design.dailyCostUsd, prices, false).closed !== null) return {board: b, site: i, grant};
    }
    return null;
  }
  // Used only when no teaching site fits the rule, or a recorded price is
  // missing. Every number in it is made up, and the screen says so.
  function invented(design) {
    const n = design.fundedDays;
    return {invented: true, name: 'Example site', bytes: Array(n).fill(4e9), prices: Array(n).fill(design.planningPrice / 4), dates: null,
      grant: design.budgetHnt / design.sitesPerBoard};
  }
  // Spend what a plan left over, one HNT at a time, on whichever site has the
  // least so far (ties by site ID). The same rule the studied candidate uses for its left-over HNT.
  function topUp(ids, grants, budget) {
    const out = grants.slice();
    for (let left = budget - sum(out); left > 0; left--) {
      let pick = 0;
      for (let i = 1; i < out.length; i++) if (out[i] < out[pick] || (out[i] === out[pick] && ids[i] < ids[pick])) pick = i;
      out[pick]++;
    }
    return out;
  }
  // The day two days before this one: the newest day a plan made on the first morning could have known.
  const before = iso => new Date(Date.parse(iso + 'T00:00:00Z') - 2 * 864e5).toISOString().slice(0, 10);
  // The ways to share the budget on one board, in whole HNT per site. The plan
  // is worked out from the 14 visible days at the planning price. `last` is the
  // same plan worked out at another price, or null when there is no such price.
  function shares(board, design, lastPrice) {
    const sites = P.visible(board.sites), ids = sites.map(s => s.id);
    const at = price => topUp(ids, P.solve(P.payoffs(sites, {cost: design.dailyCostUsd, price, cut: false}), design.budgetHnt).plan(0).grants, design.budgetHnt);
    return {even: sites.map(() => design.budgetHnt / sites.length), plan: at(design.planningPrice), last: fin(lastPrice) && lastPrice > 0 ? at(lastPrice) : null};
  }
  // One site, morning by morning. `run` is Signal.runSite's own answer and is
  // shown as it is. `fixed` is the same site and grant at the planning price.
  function ledger(ex, design) {
    const bones = ex.grant * BONES;
    const run = S.runSite(ex.bytes, bones, design.dailyCostUsd, ex.prices, false);
    const fixed = S.runSite(ex.bytes, bones, design.dailyCostUsd, design.planningPrice, false);
    return {name: ex.name, board: ex.boardName || null, invented: !!ex.invented, grant: ex.grant, dates: ex.dates, prices: ex.prices.slice(0, design.fundedDays),
      run, fixed, unpaidHnt: (bones - run.paidBones) / BONES, usable: fixed.closed === null && run.closed !== null};
  }
  // Everything this screen takes from the teaching rounds, built once.
  function world(rounds, e, f) {
    const teach = teaching(rounds), d = f.design;
    const prices = recordedPrices(e, teach.dates);
    const found = prices ? example(teach, d, prices) : null;
    const board = teach.boards[found ? found.board : 0];
    const ex = found
      ? {name: board.sites[found.site].name, boardName: board.name, bytes: board.sites[found.site].bytes, prices, dates: teach.dates, grant: found.grant}
      : invented(d);
    // The price the third act sizes this board's plan for: the recorded price two days before its first day. Null when none was recorded.
    const day = before(teach.dates[0]), known = recordedPrices(e, [day]);
    const last = known && known[0] > 0 ? {day, price: known[0]} : null;
    return {dates: teach.dates, board, shares: shares(board, d, last && last.price), last, ledger: ledger(ex, d), site: found ? found.site : -1};
  }

  // ------------------------------------------------------------ what one view says

  // The chart, the sentence above it and the notes under it, for one state.
  // `state.pick` changes two words in the sentence and nothing else.
  function view(f, state) {
    const late = state.day === LATE, d = f.design, z = f.sizing;
    // Day 21 exists at the planning price and for the $2 plan only, so that view goes back to both.
    // The plan sized for the last known price exists at recorded prices only, so that view uses them.
    const last = !late && state.size === 'last' && !!z;
    const price = late ? 'fixed' : last ? 'recorded' : state.price;
    const fellBack = late ? (state.size === 'last' ? 'size' : state.price === 'recorded' ? 'price' : false) : last && state.price !== 'recorded' ? 'valued' : state.size === 'last' && !z ? 'absent' : false;
    const set = late ? f.late : last ? z : f[price];
    const plan = state.pick === 'plan' ? 'your plan' : 'the plan', even = state.pick === 'even' ? 'your even split' : 'the even split';
    const rows = f.dates.map(x => {
      const base = {date: x.date, index: x.index, label: day(x.date)};
      if (!x.matched) return {...base, kind: 'absent', text: 'left out of ' + (last ? 'every view' : 'both views') + (x.noPrice.length ? ': no price for ' + x.noPrice.map(day).join(', ') : '')};
      if (late && !x.clean) return {...base, kind: 'outside', text: 'not in this subset'};
      const value = last ? z.at.get(x.date).value : x[price];
      return {...base, kind: value > 0 ? 'ahead' : value < 0 ? 'behind' : 'level', value,
        field: last ? 'sizing.byDate[' + z.at.get(x.date).row + '].lastPriceVsEqualGb' : 'comparison.dates[' + x.index + '].' + price + '.diffGb',
        // The outline is the view before this one: the $2 plan at recorded prices, or the same plan at the fixed price.
        ghost: last ? x.recorded : price === 'recorded' ? x.fixed : null};
    });
    let sentence, pooled;
    if (late) {
      const n = set.net, T = set.field;
      sentence = 'Through day ' + LATE + ', ' + plan + ' is ' + (n < 0 ? 'behind' : n > 0 ? 'ahead of' : 'level with') + ' ' + even +
        (n ? ' by <b>' + fig(num(Math.abs(n)), T + 'netDiffGb') + ' GB</b>.' : '.');
      pooled = {value: n, text: fig(signed(n), T + 'netDiffGb'), label: 'plan minus even split over ' + LATE + ' days, pooled over ' +
        fig(set.dates, T + 'dates.length') + ' dates (' + fig(set.boards, T + 'boards') + ' boards) at a fixed ' + token(d.planningPrice) + ' token'};
    } else if (last) {
      const T = set.field, count = (n, key) => '<b>' + fig(n, T + key) + ' of ' + fig(set.dates, T + 'dates') + '</b> dates.';
      sentence = state.pick === 'even' ? 'Against the plan sized for the last known price, ' + even + ' is ahead on ' + count(set.behind, 'datesBehind')
        : 'Sized for the last known price, ' + plan + ' is ahead of ' + even + ' on ' + count(set.ahead, 'datesAhead');
      pooled = {value: set.diffGb, text: fig(signed(set.diffGb), T + 'diffGb'), label: 'plan minus even split at recorded daily prices, pooled over the same ' +
        fig(set.dates, T + 'dates') + ' dates (' + fig(set.boards, 'sizing.boards') + ' boards)'};
    } else {
      const T = set.field;
      sentence = (price === 'fixed' ? 'At a fixed ' + token(d.planningPrice) + ' token, ' : 'At recorded daily prices, ') +
        (state.pick === 'even'
          ? even + ' is ahead of ' + plan + ' on <b>' + fig(set.behind, T + 'datesBehind') + ' of ' + fig(set.dates, T + 'dates') + '</b> dates.'
          : plan + ' is ahead of ' + even + ' on <b>' + fig(set.ahead, T + 'datesAhead') + ' of ' + fig(set.dates, T + 'dates') + '</b> dates.');
      pooled = {value: set.diffGb, text: fig(signed(set.diffGb), T + 'diffGb'), label: 'plan minus even split, pooled over ' +
        (price === 'recorded' ? 'the same ' : '') + fig(set.dates, T + 'dates') + ' dates (' + fig(set.boards, T + 'boards') + ' boards)'};
    }
    return {late, last, price, fellBack, set, rows, sentence, pooled, plan, even, scale: last ? z.scale : f.scale, planning: token(d.planningPrice)};
  }

  // ------------------------------------------------------------ markup

  const arrow = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>';
  const tick = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 6"/></svg>';
  const pct = v => (Math.round(v * 1000) / 1000) + '%';
  // Where a value sits on an axis, as a bar from zero: left edge and width in percent.
  function bar(value, scale) {
    const size = scale.max - scale.min, zero = (0 - scale.min) / size * 100, w = Math.abs(value) / size * 100;
    return 'left:' + pct(value < 0 ? zero - w : zero) + ';width:' + pct(w);
  }
  const zeroAt = scale => pct((0 - scale.min) / (scale.max - scale.min) * 100);
  function ticks(scale, unit) {
    const out = [];
    for (let v = scale.min; v <= scale.max + 1e-9; v += scale.step) out.push(v);
    return out.map((v, i) => {
      const zero = Math.abs(v) < 1e-9, edge = i === 0 ? 'first' : i === out.length - 1 ? 'last' : zero ? '' : 'mid';
      return '<i style="left:' + pct((v - scale.min) / (scale.max - scale.min) * 100) + '" class="' + (zero ? 'zero ' : '') + edge + '">' +
        (zero ? '0' : signed(v)) + (i === out.length - 1 ? ' ' + unit : '') + '</i>';
    }).join('');
  }
  const measured = '<button class="link slink" data-start="measured">Measured, modeled, not concluded</button>';

  function choices(f, state, last) {
    const d = f.design, each = d.budgetHnt / d.sitesPerBoard;
    const one = (value, title, line) => '<button class="choice" data-start="pick" data-value="' + value + '" aria-pressed="' + (state.pick === value) + '">' +
      '<span class="cmark" aria-hidden="true">' + tick + '</span><b>' + title + '</b><small>' + line + '</small></button>';
    return '<div class="choices" role="group" aria-label="Choose how to share the ' + d.budgetHnt + ' HNT">' +
      one('even', 'Split it evenly', fig(each, 'comparison.design.budgetHnt ÷ comparison.design.sitesPerBoard') + ' HNT to each of ' + fig(d.sitesPerBoard, 'comparison.design.sitesPerBoard') + ' sites') +
      // In the third act the plan is the same rule sized for another price, and the card says so.
      one('plan', 'Plan it', last ? 'What each site needs at the last known price' : 'What each site needs at a ' + fig(token(d.planningPrice), 'comparison.design.planningPrice') + ' token') + '</div>';
  }
  // The object being changed: one board, 20 sites, and who gets how much.
  function boardHtml(f, w, state, last) {
    const d = f.design, each = d.budgetHnt / d.sitesPerBoard;
    // The third act re-sizes the plan on this board too, when the board has a last known price.
    const resized = last && state.pick === 'plan' && !!w.shares.last;
    const grants = !state.pick ? null : resized ? w.shares.last : w.shares[state.pick];
    const top = Math.max(...(resized ? w.shares.last : w.shares.plan), ...w.shares.even);
    const gbText = bytes => bytes > 0 && bytes < 5e7 ? '&lt;0.1' : num(bytes / 1e9, bytes < 9.95e10 ? 1 : 0);
    // Before a choice the bars show what is known: each site's traffic, on one scale.
    const most = Math.max(1, ...w.board.sites.map(s => sum(s.bytes)));
    const tiles = w.board.sites.map((s, i) => {
      const g = grants ? grants[i] : null;
      return '<li class="tile"><span class="tname">' + esc(s.name) + '</span>' +
        '<span class="tbar" aria-hidden="true"><i style="width:' + pct(g === null ? sum(s.bytes) / most * 100 : g / top * 100) + '"></i><u style="left:' + pct(each / top * 100) + '"></u></span>' +
        '<span class="tgb">' + gbText(sum(s.bytes)) + ' GB</span>' +
        '<span class="thnt">' + (g === null ? '' : g) + '<span class="sr">' + (g === null ? 'no grant yet' : ' HNT') + '</span></span></li>';
    }).join('');
    const when = span(w.dates[0], w.dates[w.dates.length - 1]);
    const funded = resized ? grants.filter(g => g > 0).length : 0;
    const key = state.pick === 'even' ? 'Even split: every site gets ' + each + ' HNT, paid in ' + d.fundedDays + ' daily instalments.' +
        (last ? ' Sizing the plan for another price does not change an even split.' : '')
      : resized ? 'Plan, sized for a ' + usd(w.last.price) + ' token: the recorded price on ' + day(w.last.day) + ', two days before these ' + d.fundedDays + ' days. A site needs more HNT to stay open at that price, so ' +
        funded + ' of the ' + grants.length + ' sites get a grant and the largest is ' + Math.max(...grants) + ' HNT. The tick marks the even ' + each + ' HNT.'
      : state.pick === 'plan' ? (last ? 'No price was recorded for ' + day(before(w.dates[0])) + ', so this board still shows the plan sized for ' + token(d.planningPrice) + '. ' : '') + 'Plan: each site gets the whole HNT its traffic on these ' + d.fundedDays + ' days says it needs to stay open at a ' + token(d.planningPrice) +
        ' token. Left-over HNT goes to the sites with least. The tick marks the even ' + each + ' HNT.'
      : 'Each row is one hotspot and the traffic it carried in ' + d.fundedDays + ' days. Choose above to hand out the ' + d.budgetHnt + ' HNT.';
    return '<div class="startboard panel' + (state.pick ? ' ' + state.pick : ' traffic') + '" id="startboard"><div class="boardcap"><b>' + esc(w.board.name) + '</b><span>' + w.board.sites.length + ' hotspots · recorded traffic, ' + when + '</span>' +
      '<span class="bunit">' + (grants ? 'Bars and bold figures: HNT' : 'Bars: traffic in ' + d.fundedDays + ' days, one scale') + '</span></div>' +
      '<ol class="tiles" aria-label="' + (grants ? 'Grant for each site in HNT' : 'The ' + w.board.sites.length + ' sites') + '">' + tiles + '</ol>' +
      '<p class="boardkey" id="boardkey">' + key + '</p>' +
      '<p class="boardkey quieter">One teaching board, to show what the choice looks like. The results come from ' + fig(d.boardsPerDate, 'comparison.design.boardsPerDate') +
      ' other boards on each of ' + fig(f.fixed.dates, f.fixed.field + 'dates') + ' earlier dates.</p></div>';
  }
  // Fourteen dates on one signed scale. Each row is real text ("Feb 9 +145.4"),
  // so the chart reads without the bars. The bars differ in direction, in
  // pattern (solid or hatched) and in the sign of the figure, not only in colour.
  function chart(f, v, empty) {
    const scale = v.scale;
    const rows = v.rows.map(r => {
      const open = '<li class="srow ' + (empty ? 'wait' : r.kind) + '" data-date="' + r.date + '"><span class="sdate">' + r.label + '</span>';
      if (empty) return open + '<span class="strack" aria-hidden="true"></span><span class="sval"></span></li>';
      if (r.value === undefined) return open + '<span class="soff">' + r.text + '</span></li>';
      return open + '<span class="strack" aria-hidden="true">' + (r.ghost === null ? '' : '<i class="sghost" style="' + bar(r.ghost, scale) + '"></i>') + '<i class="sbar" style="' + bar(r.value, scale) + '"></i></span>' +
        '<span class="sval">' + fig(signed(r.value, 1), r.field) + '<span class="sr"> GB, ' + (r.kind === 'ahead' ? 'plan ahead' : r.kind === 'behind' ? 'even split ahead' : 'level') + '</span></span></li>';
    }).join('');
    return '<div class="schart" id="startchart" style="--zero:' + zeroAt(scale) + '"><div class="saxis" aria-hidden="true"><span>Date</span><span class="sticks">' + ticks(scale, 'GB') + '</span><span>GB</span></div>' +
      '<ol class="srows" aria-label="Plan minus even split in GB, one row per decision date">' + rows + '</ol></div>';
  }
  function legend(v) {
    return '<div class="slegend"><span class="lg ahead">Plan served more</span><span class="lg behind">Even split served more</span>' +
      (v.last ? '<span class="lg ghost">Outline: same date, plan sized for ' + v.planning + '</span>' : v.price === 'recorded' && !v.late ? '<span class="lg ghost">Outline: same date at the fixed price</span>' : '') + '</div>';
  }
  // The same figures as a real table. One table for every state of the screen:
  // the three sets of dates sit in their own columns and rows and are never added together.
  function table(f) {
    const d = f.design, P2 = token(d.planningPrice), Z = f.sizing;
    const body = f.dates.map(x => {
      const where = 'comparison.dates[' + x.index + '].', zr = Z && x.matched ? Z.at.get(x.date) : null;
      return '<tr><th scope="row">' + day(x.date) + '</th><td>' + day(x.scored[0]) + ' to ' + day(x.scored[1]) + '</td>' + (x.matched
        ? '<td>' + fig(signed(x.fixed, 1), where + 'fixed.diffGb') + '</td><td>' + fig(signed(x.recorded, 1), where + 'recorded.diffGb') + '</td>' +
          (zr ? '<td>' + fig(signed(zr.value, 1), 'sizing.byDate[' + zr.row + '].lastPriceVsEqualGb') + '</td>' : '') + '<td>' +
          fig(usd(x.minPrice), where + 'recorded.minPrice') + ' to ' + fig(usd(x.maxPrice), where + 'recorded.maxPrice') + '</td><td>' + (x.clean ? 'yes' : 'no') + '</td>'
        : '<td colspan="' + (Z ? 5 : 4) + '" class="off">Left out of ' + (Z ? 'every column' : 'both columns') + (x.noPrice.length ? ': no price was recorded for ' + x.noPrice.map(day).join(', ') : '') + '</td>') + '</tr>';
    }).join('');
    const F = f.fixed, R = f.recorded, L = f.late;
    return '<details class="stable" id="starttable"><summary>Show the dates as a table</summary><div class="scroll" tabindex="0" role="region" aria-label="The dates as a table">' +
      '<table><caption>Plan minus even split, GB served in the ' + d.fundedDays + ' funded days, ' + d.boardsPerDate + ' boards per date. Year ' + year(f.dates[0].date) + '.</caption>' +
      '<thead><tr><th scope="col">Decision date</th><th scope="col">Days scored</th><th scope="col">At a fixed ' + P2 + ' · GB</th><th scope="col">At recorded prices · GB</th>' + (Z ? '<th scope="col">Plan sized for the last known price, at recorded prices · GB</th>' : '') + '<th scope="col">1 HNT in those days</th><th scope="col">In the day-' + LATE + ' subset</th></tr></thead>' +
      '<tbody>' + body + '</tbody><tfoot>' +
      '<tr><th scope="row" colspan="2">Pooled over ' + fig(F.dates, F.field + 'dates') + ' dates, ' + fig(F.boards, F.field + 'boards') + ' boards</th><td>' + fig(signed(F.diffGb, 2), F.field + 'diffGb') + '</td><td>' + fig(signed(R.diffGb, 2), R.field + 'diffGb') + '</td>' + (Z ? '<td>' + fig(signed(Z.diffGb, 2), Z.field + 'diffGb') + '</td>' : '') + '<td></td><td></td></tr>' +
      '<tr><th scope="row" colspan="2">Dates with the plan ahead</th><td>' + fig(F.ahead, F.field + 'datesAhead') + ' of ' + fig(F.dates, F.field + 'dates') + '</td><td>' + fig(R.ahead, R.field + 'datesAhead') + ' of ' + fig(R.dates, R.field + 'dates') + '</td>' + (Z ? '<td>' + fig(Z.ahead, Z.field + 'datesAhead') + ' of ' + fig(Z.dates, Z.field + 'dates') + '</td>' : '') + '<td></td><td></td></tr>' +
      '</tfoot></table>' +
      '<table><caption>The day-' + LATE + ' subset: ' + fig(L.dates, L.field + 'dates.length') + ' dates, ' + fig(L.boards, L.field + 'boards') + ' boards, at a fixed ' + P2 + ' token. Plan minus even split.</caption>' +
      '<tbody><tr><th scope="row">Days 1 to ' + d.fundedDays + ', grants paid · GB</th><td>' + fig(signed(L.funded, 2), L.field + 'fundedDiffGb') + '</td></tr>' +
      '<tr><th scope="row">Days ' + (d.fundedDays + 1) + ' to ' + LATE + ', grants stopped · GB</th><td>' + fig(signed(L.after, 2), L.field + 'weekThreeDiffGb') + '</td></tr>' +
      '<tr><th scope="row">All ' + LATE + ' days · GB</th><td>' + fig(signed(L.net, 2), L.field + 'netDiffGb') + '</td></tr></tbody></table></div></details>';
  }
  // Day 21: the three pooled figures on one scale of their own, then how many sites were still open.
  function lateBlock(f) {
    const L = f.late, d = f.design, scale = f.lateScale, o = L.online;
    const row = (label, value, field, strong) => '<li class="srow ' + (value > 0 ? 'ahead' : value < 0 ? 'behind' : 'level') + (strong ? ' net' : '') + '"><span class="sdate">' + label + '</span>' +
      '<span class="strack" aria-hidden="true"><i class="sbar" style="' + bar(value, scale) + '"></i></span><span class="sval">' + fig(signed(value), L.field + field) + '<span class="sr"> GB</span></span></li>';
    return '<div class="slate" id="startlate"><h3>The same ' + fig(L.dates, L.field + 'dates.length') + ' dates, added up</h3>' +
      '<p class="slatecap">' + fig(L.boards, L.field + 'boards') + ' boards · plan minus even split · GB served</p>' +
      '<div class="schart wide" style="--zero:' + zeroAt(scale) + '"><div class="saxis" aria-hidden="true"><span></span><span class="sticks">' + ticks(scale, 'GB') + '</span><span>GB</span></div><ol class="srows">' +
      row('Days 1 to ' + d.fundedDays + '<small>grants paid</small>', L.funded, 'fundedDiffGb') +
      row('Days ' + (d.fundedDays + 1) + ' to ' + LATE + '<small>grants stopped</small>', L.after, 'weekThreeDiffGb') +
      row('All ' + LATE + ' days<small>net</small>', L.net, 'netDiffGb', true) + '</ol></div>' +
      '<p class="sfine">Sites still open, out of ' + d.sitesPerBoard + ' per board (mean of ' + fig(L.boards, L.field + 'boards') + ' boards). Day ' + d.fundedDays + ': plan ' + fig(num(o.plan14, 1), L.field + 'candidateOnlineDay14') +
      ', even split ' + fig(num(o.even14, 1), L.field + 'baselineOnlineDay14') + '. Day ' + LATE + ': plan ' + fig(num(o.plan21, 1), L.field + 'candidateOnlineDay21') + ', even split ' + fig(num(o.even21, 1), L.field + 'baselineOnlineDay21') + '.</p></div>';
  }
  function notes(f, v) {
    const d = f.design, P2 = token(d.planningPrice), absent = f.dates.filter(x => !x.matched);
    const out = [];
    if (v.late) {
      out.push('<p id="startsubset"><b>A subset.</b> ' + fig(f.late.dates, f.late.field + 'dates.length') + ' of the ' + fig(f.fixed.dates, f.fixed.field + 'dates') +
        ' dates: windows that do not overlap when each is followed for ' + LATE + ' days. ' + (v.fellBack === 'size'
          ? 'There are no day-' + LATE + ' figures for the plan sized for the last known price, so this view goes back to the plan sized for ' + P2 + ', at the fixed ' + P2 + ' price, for the same ' + f.late.dates + ' dates.'
          : v.fellBack ? 'There are no day-' + LATE + ' figures at recorded prices, so this view goes back to the fixed ' + P2 + ' comparison for the same ' + f.late.dates + ' dates.'
          : 'Every figure here is at the fixed ' + P2 + ' token.') + '</p>');
    } else if (v.last) {
      const Z = f.sizing, A = 'sizing.arms.';
      out.push('<p id="startchanged"><b>What changed:</b> the price each plan was sized for. Not ' + P2 + ', but the recorded price two days before each decision date: ' +
        fig(usd(Z.price.min), 'sizing.planningPrice.min') + ' to ' + fig(usd(Z.price.max), 'sizing.planningPrice.max') + '. <b>What did not change:</b> the planner, the boards, the traffic and the recorded prices each instalment is valued at.' +
        (v.fellBack === 'valued' ? ' This plan was measured at recorded prices only, so this view uses them.' : '') + '</p>');
      out.push('<p id="startcost"><b>What it cost:</b> this plan paid out ' + fig(num(Z.paid.plan), A + 'lastPricePlan.paidPct') + '% of its HNT. The even split paid out ' + fig(num(Z.paid.even), A + 'equal.paidPct') +
        '%. On an average board it gave a grant to ' + fig(num(Z.funded, 1), A + 'lastPricePlan.fundedSites') + ' of the ' + d.sitesPerBoard + ' sites.</p>');
      out.push('<p id="startlimits"><b>Not measured:</b> day ' + LATE + ', so that step is switched off here.' + (f.late.funded > 0 && f.late.net < 0 ? ' For the plan sized for ' + P2 + ', the lead reversed once the grants stopped.' : '') +
        ' <b>Assumed:</b> that the price from two days earlier was known when each plan was made. No publication time has been verified. One exploratory run, on dates that had already been studied. ' +
        '<a class="link" href="findings.html#sizing">Read the sizing follow-up</a></p>');
    } else if (v.price === 'recorded') {
      out.push('<p id="startchanged"><b>What changed:</b> what each morning’s payment was worth. In these windows 1 HNT was worth ' + usd(f.window.min) + ' to ' + usd(f.window.max) + ', not ' + P2 +
        '. <b>What did not change:</b> the sites, the grants and the traffic.</p>');
      if (f.sizing && f.prices.max < d.planningPrice) out.push('<p id="startact" class="sact"><span>The plan was sized for a ' + P2 + ' token. No recorded price was that high.</span> ' +
        '<button class="link" data-start="size" data-value="last">Size the plan for the last known price ' + arrow + '</button></p>');
      if (v.fellBack === 'absent') out.push('<p id="startnosize">The sizing follow-up is not in this build, so this view shows the plan sized for ' + P2 + '.</p>');
    } else {
      out.push('<p id="startchanged">Every instalment is valued at ' + P2 + ' here. ' + (f.prices.max < d.planningPrice
        ? 'That is an assumption: on all ' + fig(num(f.prices.days), 'prices.days') + ' days with a recorded price, 1 HNT was worth less (the highest was ' + fig(usd(f.prices.max), 'prices.max') + ').'
        : 'That is an assumption, not the recorded price.') + '</p>');
      if (v.fellBack === 'absent') out.push('<p id="startnosize">The sizing follow-up is not in this build, so this view shows the plan sized for ' + P2 + '.</p>');
    }
    if (!v.late && absent.length) out.push('<p id="startabsent">' + absent.map(x => day(x.date)).join(', ') + (absent.length === 1 ? ' is' : ' are') + ' left out of ' + (v.last ? 'this view too' : 'both price views') +
      (absent[0].noPrice.length ? ': its ' + d.fundedDays + ' days include ' + absent[0].noPrice.map(day).join(', ') + ', a day with no payment records' : '') +
      '. ' + (v.last ? 'All three views use' : 'Both views use') + ' the same ' + fig(f.fixed.dates, f.fixed.field + 'dates') + ' dates.</p>');
    return out.join('');
  }
  // Before a choice: what the next minute holds, in the order the controls appear.
  function steps(f) {
    const d = f.design, P2 = token(d.planningPrice);
    const li = (title, line) => '<li><b>' + title + '</b><span>' + line + '</span></li>';
    return '<ol class="ssteps" id="startsteps">' +
      li('Change what a token is worth', 'From an assumed ' + P2 + ' to the price recorded each day.') +
      (f.sizing ? li('Size the plan for a price it could have known', 'The last price recorded before each date.') : '') +
      li('Move time forward', 'To day ' + LATE + ', a week after the grants stop.') +
      li('Follow one site’s cash', 'Morning by morning, to the day it cannot pay.') + '</ol>';
  }
  function result(f, state) {
    const d = f.design, P2 = token(d.planningPrice), first = f.dates[0], last = f.dates[f.dates.length - 1];
    const head = '<div class="stephead"><span class="kicker">Simulated on recorded traffic <span>·</span> ' + span(first.scored[0], last.scored[1]) + '</span>' + measured + '</div>';
    if (!state.pick) {
      const v = view(f, {...state, day: DEFAULTS.day, price: DEFAULTS.price});
      return '<section class="startresult panel waiting" id="startresult" aria-labelledby="startverdict">' + head +
        '<h2 class="verdict" id="startverdict">Choose one. Then see ' + fig(f.fixed.dates, f.fixed.field + 'dates') + ' past dates fill in.</h2>' +
        '<p class="pooledline">The same two rules, replayed on ' + fig(d.boardsPerDate, 'comparison.design.boardsPerDate') + ' boards on each date. Then, one step at a time:</p>' +
        steps(f) + '</section>';
    }
    const v = view(f, state);
    const seg = (name, value, label, on, off) => '<button data-start="' + name + '" data-value="' + value + '" aria-pressed="' + on + '"' + (off ? ' disabled' : '') + '>' + label + '</button>';
    return '<section class="startresult panel" id="startresult" aria-labelledby="startverdict">' + head +
      '<div class="says" aria-live="polite"><h2 class="verdict" id="startverdict">' + v.sentence + '</h2>' +
      '<p class="pooledline"><b class="' + (v.pooled.value > 0 ? 'pos' : v.pooled.value < 0 ? 'neg' : '') + '">' + v.pooled.text + ' GB</b> ' + v.pooled.label + '</p></div>' +
      '<div class="sctl"><div class="ctl"><span id="pricelabel">Value each instalment at</span><div class="seg" role="group" aria-labelledby="pricelabel">' +
      seg('price', 'fixed', P2 + ' fixed', v.price === 'fixed') + seg('price', 'recorded', 'Recorded daily prices', v.price === 'recorded', v.late) + '</div></div>' +
      (f.sizing ? '<div class="ctl"><span id="sizelabel">Size the plan for</span><div class="seg" role="group" aria-labelledby="sizelabel">' +
      seg('size', 'two', P2 + ' token', !v.last) + seg('size', 'last', 'Last known price', v.last, v.late) + '</div></div>' : '') +
      '<div class="ctl"><span id="daylabel">Move time forward</span><div class="seg" role="group" aria-labelledby="daylabel">' +
      seg('day', '14', 'Day ' + d.fundedDays, !v.late) + seg('day', String(LATE), 'Day ' + LATE, v.late, v.last) + '</div></div></div>' +
      '<div class="scap"><span>Plan minus even split · GB served in the ' + d.fundedDays + ' funded days · ' + d.boardsPerDate + ' boards per date' + (v.last ? ' · <b>wider scale in this view</b>' : '') + '</span>' + legend(v) + '</div>' +
      chart(f, v, false) +
      '<div class="slateslot">' + (v.late ? lateBlock(f) : '') + '</div>' +
      '<div class="snotes" id="startnotes">' + notes(f, v) + '</div>' + table(f) + '</section>';
  }
  // On a phone the ledger is laid out as one block per morning. That drops the
  // browser's own table roles, so they are written out here.
  const roles = html => html.replace('<table ', '<table role="table" ').replace(/<(thead|tbody)>/g, '<$1 role="rowgroup">').replace(/<tr/g, '<tr role="row"')
    .replace(/<th scope="col"/g, '<th scope="col" role="columnheader"').replace(/<th scope="row"/g, '<th scope="row" role="rowheader"').replace(/<td/g, '<td role="cell"');
  // One site, morning by morning. Every money figure is a field of Signal.runSite's ledger.
  function ledgerHtml(f, w) {
    const L = w.ledger, d = f.design, n = d.fundedDays, cost = usd(d.dailyCostUsd);
    if (!L.usable) return '';
    const when = i => L.dates ? day(L.dates[i]) : 'Day ' + (i + 1);
    const cell = (label, html, cls) => '<td data-label="' + label + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + html + '</td>';
    const head = i => '<th scope="row">' + when(i) + '<small>morning ' + (i + 1) + '</small></th>' + cell('1 HNT was worth', usd(L.prices[i]));
    const rows = [];
    for (const r of L.run.ledger) {
      if (r.open) rows.push('<tr>' + head(r.day) + cell('Cash at start', usd(r.start)) + cell('Instalment', '+' + usd(r.grant)) +
        cell('Check against ' + cost, usd(r.ready) + ' <span class="ok">covers it</span>') + cell('Cost paid', usd(-r.cost)) +
        cell('Fee earned', '+' + usd(r.income) + ' <small>' + num(r.gb, 2) + ' GB</small>') + cell('Cash at end', usd(r.end), 'end') + '</tr>');
      else rows.push('<tr class="missed" id="startmissed">' + head(r.day) + cell('Cash at start', usd(r.start)) + cell('Instalment', '+' + usd(r.grant)) +
        '<td colspan="4" class="why" data-label="Check against ' + cost + '"><strong>Could not pay.</strong> ' + usd(r.ready) + ' is ' + usd(d.dailyCostUsd - r.ready) + ' short of the ' + cost + ' cost. The site closes.</td></tr>');
    }
    // The mornings after the closure are all the same, so they share one row that counts them.
    const closed = L.run.closed + 1, left = n - closed;
    if (left > 0) rows.push('<tr class="unpaid"><th scope="row">' + when(closed) + (left > 1 ? ' to ' + when(n - 1) : '') + '</th><td colspan="7" class="why" data-label="Site closed">Closed. ' +
      plural(left, 'instalment', 'instalments') + ' not paid.</td></tr>');
    const shut = L.run.closed, miss = L.run.ledger[shut], later = n - shut - 1;
    const who = L.invented ? 'The invented site' : esc(L.name);
    return '<section class="startledger" id="startledger" aria-labelledby="ledgerhead"><div class="stephead"><span class="kicker">' +
      (L.invented ? 'Invented example <span>·</span> not a real site' : 'One site <span>·</span> ' + esc(L.board) + ' <span>·</span> ' + span(L.dates[0], L.dates[n - 1])) + '</span>' + measured + '</div>' +
      '<h2 id="ledgerhead">Why ' + (L.invented ? 'a site misses' : esc(L.name) + ' missed') + ' a morning payment</h2>' +
      '<p class="lede">' + (L.invented ? 'No teaching site fits this example, so the site, its traffic and the prices below are invented. '
        : esc(L.name) + ' is one of the ' + d.sitesPerBoard + ' sites on the board above. ') +
      'An even split gives it ' + L.grant + ' HNT in ' + n + ' daily instalments. Each morning the instalment arrives, then the site must hold the ' + cost +
      ' daily cost to open. It starts with ' + usd(d.reserveUsd) + ' and earns ' + usd(d.feePerGbUsd) + ' per GB. Each instalment below is valued at ' +
      (L.invented ? 'an invented price.' : 'that day’s recorded price.') + '</p>' +
      '<div class="ledgergrid"><div class="scroll" tabindex="0" role="region" aria-label="Ledger">' + roles('<table class="sledger"><caption class="sr">' + who + ': ' + L.grant + ' HNT in ' + n + ' daily instalments, morning by morning</caption>' +
      '<thead><tr><th scope="col">Morning</th><th scope="col">1 HNT was worth</th><th scope="col">Cash at start</th><th scope="col">Instalment</th><th scope="col">Check against ' + cost +
      '</th><th scope="col">Cost paid</th><th scope="col">Fee earned</th><th scope="col">Cash at end</th></tr></thead><tbody>' + rows.join('') + '</tbody></table>') + '</div>' +
      '<div class="ledgersay"><p><b>' + when(shut) + ', morning ' + (shut + 1) + '.</b> ' + who + ' held ' + usd(miss.ready) + ' after the instalment, ' + usd(d.dailyCostUsd - miss.ready) +
      ' short. It closed, and the ' + plural(later, 'later instalment was', 'later instalments were') + ' not paid: ' + num(L.unpaidHnt, 2) + ' of the ' + L.grant + ' HNT.</p>' +
      '<p><b>At a fixed ' + token(d.planningPrice) + '.</b> The same instalment is worth ' + usd(L.fixed.ledger[0].grant) + ' each morning. ' + who + ' stays open all ' + n +
      ' days and ends with ' + usd(L.fixed.cash) + '.</p>' +
      '<p class="sfine">' + (L.invented ? 'Everything in this example is invented.' : esc(L.name) + ' is an alias for one real hotspot. Its traffic and the prices are recorded.') +
      ' The grant, the ' + cost + ' cost, the ' + usd(d.reserveUsd) + ' starting cash and the closure are modeled. Amounts are rounded to the cent. Sums use the exact values.</p></div></div></section>';
  }
  function next(state) {
    const item = (href, title, line) => '<li><a href="' + href + '"><b>' + title + ' ' + arrow + '</b><span>' + line + '</span></a></li>';
    return '<section class="startnext" id="startnext" aria-labelledby="nexthead"><h2 id="nexthead">Where next</h2><ul>' +
      item('#draft', 'Play the forecasting Challenge', 'Pick five hotspots from two weeks of traffic, then see the week that followed.') +
      item('#lab', 'Open the Funding lab', 'Share the HNT across one board yourself and change the price.') +
      item('findings.html', 'Read the Findings', 'The same comparison with its sources, the daily prices and the network record.') + '</ul>' +
      '<p class="startagain">' + (state.pick ? '<a class="link" href="#start">Start over</a><button class="link" data-start="copy">Copy a link to this view</button>' : '') + '</p></section>';
  }
  // The whole screen for one state. `bad` lists link parameters that fell back to a default.
  function page(f, w, state, bad) {
    const d = f.design, note = badNote(bad || []);
    return '<div class="start' + (state.pick ? ' picked' : '') + '" id="start">' +
      '<div class="startwarnslot">' + (note ? '<p class="startwarn" id="startwarn" role="status">' + note + '</p>' : '') + '</div>' +
      '<div class="starthead"><div class="kicker">Historical replay <span>·</span> Helium Mobile <span>·</span> not live data</div>' +
      '<h1 id="starthead">You have ' + fig(d.budgetHnt, 'comparison.design.budgetHnt') + ' HNT. Can you beat an even split?</h1></div>' +
      '<div class="startgrid"><section class="startchoose" aria-labelledby="starthead">' + choices(f, state, !!state.pick && view(f, state).last) + boardHtml(f, w, state, !!state.pick && view(f, state).last) + '</section>' + result(f, state) + '</div>' +
      '<div class="startledgerslot">' + (state.pick ? ledgerHtml(f, w) : '') + '</div>' + next(state) + '</div>';
  }
  // What is measured, what is modeled, what cannot be concluded. One click away on every step.
  function measuredHtml(f) {
    const d = f.design;
    return '<dl class="skey"><div><dt>Measured</dt><dd>Daily traffic for each hotspot, the payment records and the daily HNT price are historical Helium Mobile records, ' + span(f.range[0], f.range[1]) +
      '. The daily price is the middle price written on that day’s payment records.</dd></div>' +
      '<div><dt>Modeled</dt><dd>The grants, the decisions and every closure. No real grant was paid. Each site starts with ' + usd(d.reserveUsd) + ', pays ' + usd(d.dailyCostUsd) + ' a day and earns ' + usd(d.feePerGbUsd) +
      ' per GB. A site that cannot pay one morning closes and gets no later instalment. Both rules share ' + d.budgetHnt + ' whole HNT across ' + d.sitesPerBoard + ' sites.</dd></div>' +
      '<div><dt>Cannot be concluded</dt><dd><ul>' + f.limits.map(l => '<li>' + esc(l) + '</li>').join('') + '<li>Nothing here says what an operator would earn or save.</li></ul></dd></div>' +
      (f.sizing ? '<div><dt>The sizing follow-up</dt><dd>' + esc(f.sizing.status) + ' ' + esc(f.sizing.assumption.replace(/^REVISED-HISTORY ASSUMPTION: t/, 'T')) + '</dd></div>' : '') + '</dl>' +
      '<p class="sfine">' + esc(f.kind) + '</p><p><a class="link slink" href="findings.html">Read the Findings for sources and methods</a></p>';
  }
  const REASONS = {missing: 'did not load', parse: 'could not be read', schema: 'is not the version this screen reads', stale: 'does not agree with itself', board: 'could not be combined with the teaching rounds'};
  function down(reason) {
    return '<div class="start" id="start"><section class="startdown panel" id="startdown"><div class="kicker">Start <span>·</span> unavailable</div>' +
      '<h1 id="starthead">The first minute is not available in this build</h1>' +
      '<p>This screen reads every figure from one file of aggregates, evidence.json. That file ' + (REASONS[reason] || REASONS.missing) + '. No figure is shown, because a figure that may be out of date is worse than none.</p>' +
      '<p>Everything else still works.</p></section>' + next({pick: null}) + '</div>';
  }
  const loading = '<div class="start" id="start"><p class="startwait">Loading the evidence…</p></div>';
  // One line for the shell: what the data is, and its dates. `f` is null when evidence.json is not available.
  function status(rounds, f) {
    const all = rounds && Array.isArray(rounds.dates) && rounds.dates.length && rounds.dates.every(v => ISO.test(v)) ? rounds.dates : null;
    const first = f && f.dates[0], last = f && f.dates[f.dates.length - 1];
    return '<span><b>Historical replay.</b> Not live data.</span>' +
      (all ? '<span>Teaching rounds: ' + span(all[0], all[all.length - 1]) + '</span>' : '') +
      (f ? '<span>Development aggregates: ' + f.studied.dates + ' decision dates, ' + span(first.date, last.date) + '</span>'
         : '<span>Development aggregates: not available in this build</span>');
  }

  const api = {SCHEMA, PARAMS, DEFAULTS, LATE, REASONS, parse, link, badNote, facts, axis, recordedPrices, teaching, example, invented, topUp, shares, ledger, world, view, before,
    page, down, status, measuredHtml, format: {num, signed, usd, token, day}, title: 'Start'};
  if (node) { module.exports = api; return; }

  // ------------------------------------------------------------ the browser part

  let host = null, state = {...DEFAULTS}, bad = [], rounds = null;
  let entry = null;               // the evidence file: {state: 'loading' | 'ready' | 'down', ...}
  let built = null;               // the teaching board and ledger, built once per rounds file

  // Fetch and check evidence.json once. A failed load is tried again on a later visit.
  function load() {
    if (entry && entry.state !== 'down') return entry.promise;
    const mine = {state: 'loading'};
    mine.promise = fetch('evidence.json').then(reply => {
      if (!reply.ok) fail('missing', 'evidence.json did not load');
      return reply.text();
    }).then(text => {
      let e;
      try { e = JSON.parse(text); } catch { fail('parse', 'evidence.json is not JSON'); }
      mine.facts = facts(e); mine.evidence = e; mine.state = 'ready';
    }).catch(err => { mine.state = 'down'; mine.reason = REASONS[err.code] ? err.code : 'missing'; }).then(() => mine);
    entry = mine;
    return mine.promise;
  }
  const open = () => !!host && !!host.querySelector('#start');
  function markup() {
    if (!entry || entry.state === 'loading') return loading;
    if (entry.state === 'down') return down(entry.reason);
    try {
      if (!built || built.rounds !== rounds || built.evidence !== entry.evidence) built = {rounds, evidence: entry.evidence, world: world(rounds, entry.evidence, entry.facts)};
    } catch { return down('board'); }
    return page(entry.facts, built.world, state, bad);
  }
  // Bring the page in line with new markup without replacing what has not
  // changed. Controls keep keyboard focus and bars move instead of jumping.
  function morph(from, to) {
    if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) { from.replaceWith(to.cloneNode(true)); return; }
    if (from.nodeType === 3) { if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue; return; }
    if (from.nodeType !== 1) return;
    for (const a of [...from.attributes]) if (!to.hasAttribute(a.name) && !(a.name === 'open' && from.nodeName === 'DETAILS')) from.removeAttribute(a.name);
    for (const a of [...to.attributes]) if (from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value);
    const a = [...from.childNodes], b = [...to.childNodes];
    if (a.length !== b.length || a.some((n, i) => n.nodeType !== b[i].nodeType || n.nodeName !== b[i].nodeName)) { from.innerHTML = to.innerHTML; return; }
    a.forEach((n, i) => morph(n, b[i]));
  }
  function draw(fresh) {
    const html = markup(), now = host.querySelector('#start');
    if (fresh || !now) { host.innerHTML = html; return; }
    const active = document.activeElement, key = active && active.dataset && active.dataset.start ? '[data-start="' + active.dataset.start + '"]' + (active.dataset.value ? '[data-value="' + active.dataset.value + '"]' : '') : null;
    const next = document.createElement('div');
    next.innerHTML = html;
    morph(now, next.firstElementChild);
    if (key && document.activeElement !== active) { const back = host.querySelector(key + ':not(:disabled)'); if (back) back.focus({preventScroll: true}); }
  }
  function act(kind, value, button) {
    if (kind === 'measured') { if (entry && entry.state === 'ready') root.openSheet('What is measured, what is modeled', measuredHtml(entry.facts)); return; }
    if (kind === 'copy') { copy(button); return; }
    if (!Object.prototype.hasOwnProperty.call(PARAMS, kind) || !PARAMS[kind].includes(value)) return;
    const before = link(state), first = !state.pick;
    state = {...state, [kind]: kind === 'day' ? Number(value) : value};
    // The plan sized for the last known price exists at recorded prices and day 14 only. Asking for it goes there, and asking for the fixed price leaves it.
    if (kind === 'size' && value === 'last') state = {...state, price: 'recorded', day: DEFAULTS.day};
    if (kind === 'price' && value === 'fixed') state = {...state, size: DEFAULTS.size};
    if (link(state) === before && !bad.length) return;
    bad = [];
    // The link changes in place. No history entry and no jump: the page under the visitor's finger stays put.
    history.replaceState(null, '', link(state));
    draw(false);
    const smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    // Two exceptions. On a narrow screen the answer to the first choice lands below the board, so it is brought into view.
    const says = first && state.pick && host.querySelector('#startresult');
    if (says && says.getBoundingClientRect().top > innerHeight * 0.6) says.scrollIntoView({block: 'start', behavior: smooth});
    // And a step pressed from the notes under the chart: that link is gone once pressed and its answer is above it.
    // The answer is brought into view, and the focus goes to the control that now shows the choice.
    if (button && !button.isConnected) {
      const now = host.querySelector('[data-start="' + kind + '"][data-value="' + value + '"]:not(:disabled)'), top = host.querySelector('#startresult');
      if (now) now.focus({preventScroll: true});
      if (top && (top.getBoundingClientRect().top < 0 || top.getBoundingClientRect().top > innerHeight * 0.6)) top.scrollIntoView({block: 'start', behavior: smooth});
    }
  }
  function copy(button) {
    const url = location.href.split('#')[0] + link(state);
    const say = text => { button.textContent = text; setTimeout(() => { if (button.isConnected) button.textContent = 'Copy a link to this view'; }, 1800); };
    const fallback = () => { root.openSheet('Link to this view', '<p>Copy this link.</p><textarea readonly id="resultText"></textarea>'); const box = document.querySelector('#resultText'); box.value = url; box.select(); };
    try { navigator.clipboard.writeText(url).then(() => say('Link copied'), fallback); } catch { fallback(); }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-start]');
    if (b && open() && host.contains(b) && !b.disabled) act(b.dataset.start, b.dataset.value, b);
  });

  // Called by app.js when the address is #start. `query` is the text after "?".
  api.render = function (main, input) {
    host = main; rounds = input.rounds;
    ({state, bad} = parse(input.query));
    draw(true);
    load().then(() => { if (open()) draw(true); });
  };
  // For the shell: the facts once the file has been read, or null when it is not available.
  api.load = () => load().then(mine => mine.state === 'ready' ? mine.facts : null);
  // The same answer without waiting: undefined while the file is still on its way.
  api.peek = () => !entry || entry.state === 'loading' ? undefined : entry.state === 'ready' ? entry.facts : null;
  root.SignalStart = api;
})(globalThis);
