/* Walk-forward benchmark: decide with the past, score on the next 14 days,
   step forward 14 days, repeat.

   The one rule everything here is built around: a decision at day t may read
   only what had arrived before day t. decide() never touches the panel
   directly. It works from asOf(), a copy that physically ends at day t, so a
   policy cannot peek even by mistake. leakCheck() then proves it by rewriting
   every later record and confirming that no decision moved. */
'use strict';
const L = require('./lib.js'), Paired = require('./paired.js');
const {S} = L;

// Written down before any result was computed. See research/README.md.
const PROTOCOL = Object.freeze({
  version: L.VERSION,
  window: 14,             // days scored after each decision; windows never overlap
  block: 7,               // one weekday-aligned week
  lookbackWeeks: 8,       // past weeks a decision may resample
  boardSize: 20, boardsPerDecision: 10,
  budget: 100, cost: 1.25, price: 2, cut: false,
  draws: 200,             // resampled two-week futures per board
  finalWindows: 3,        // the last windows stay unscored until openFinal is set
  seed: 'signal-research-1',
  // The nine methods protocol 1.0 listed, written out. A method added later
  // (lib.js `exact+topup`) is asked for by name and never joins this list.
  policies: Object.freeze(['none', 'equal', 'traffic', 'capped', 'five', 'flex', 'flex+topup', 'robust', 'robust+topup']),
});
// THE DECISION CLOCK. A decision for day t is made at 00:00 UTC on day t from
// what had arrived by then. `buffer` is how many of the newest days it leaves
// out because their reports cannot have arrived yet:
//   0  history ends at day t-1. This is protocol 1.0. It only works if every
//      report for day t-1 is in before midnight, which real batches are not.
//   1  history ends at day t-2, the last day that has closed AND reported.
// The buffer is not in PROTOCOL: 1.0 did not have one, and changing the clock
// is Richard's decision (research/PROTOCOL-AMENDMENT-DRAFT.md).
const bufferOf = cfg => {
  const b = cfg.buffer || 0;
  if (!Number.isSafeInteger(b) || b < 0 || b >= cfg.block) throw RangeError('The buffer is a whole number of days, fewer than one week');
  return b;
};
// Days of history one decision reads: eight whole weeks ending at the last usable day.
const historyNeeded = (cfg = PROTOCOL) => cfg.lookbackWeeks * cfg.block + bufferOf(cfg);
// Past week j (0 is the newest), as the seven day numbers that line up weekday
// for weekday with the first week being decided. With no buffer that is simply
// days t-7 to t-1. With a buffer of one, day t-1 is not usable, so the seventh
// weekday comes from day t-8: the newest usable day that IS that weekday.
// Nothing is shifted: a Sunday is always forecast from a Sunday.
function alignedWeek(t, j, cfg) {
  const h = t - bufferOf(cfg);
  return Array.from({length: cfg.block}, (_, d) => { const x = t - cfg.block + d; return (x < h ? x : x - cfg.block) - cfg.block * j; });
}

// signal-panel-1 holds one value per site and day. signal-panel-2 can also
// hold the values a later correction replaced, and says where its arrival
// times came from. Both load; a panel-1 file is simply one with no history.
const FORMAT = 'signal-panel-2', FORMATS = Object.freeze(['signal-panel-1', FORMAT]);
const AVAILABILITY = Object.freeze(['published', 'received', 'assumed']);
const DAY_MS = 86400000;

// ------------------------------------------------------------ the panel

// One row per site, one column per calendar day. null means "no report was
// recorded", which is different from a recorded 0. source[d] === false means
// the whole day could not be verified at the source: nothing is known.
// arrived[d] is the first decision day that could have seen the report
// (default: the next day).
//
// Two dates matter for every value: the day it DESCRIBES and the morning it
// became AVAILABLE. If a report was corrected later, `earlier` keeps what was
// known before: [{day, bytes, arrived}], oldest first. bytes[d] is always the
// newest version and arrived[d] is when that newest version came in.
//
// `availability` says what the arrival times are:
//   published  when the value appeared in the public data (the real thing)
//   received   when Helium received the report (earlier than publication)
//   assumed    nothing known: every value is taken to arrive the next morning
function loadPanel(raw) {
  if (!raw || !FORMATS.includes(raw.format) || !Array.isArray(raw.days) || !Array.isArray(raw.sites)) throw Error('Not a ' + FORMAT + ' panel');
  const availability = raw.availability || (raw.sites.some(s => s.arrived) ? 'received' : 'assumed');
  if (!AVAILABILITY.includes(availability)) throw Error('Availability is one of: ' + AVAILABILITY.join(', '));
  const n = raw.days.length, source = raw.source || raw.days.map(() => true);
  const times = raw.days.map(d => /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(d + 'T00:00:00Z') : NaN);
  if (!n || times.some(Number.isNaN)) throw Error('Days must be ISO dates');
  for (let d = 1; d < n; d++) if (times[d] - times[d - 1] !== DAY_MS)
    throw Error('Days must be consecutive. ' + raw.days[d - 1] + ' is followed by ' + raw.days[d] + '. List a missing day and mark its source false');
  if (source.length !== n || source.some(v => typeof v !== 'boolean')) throw Error('One source flag per day');
  if (new Set(raw.sites.map(s => s.id)).size !== raw.sites.length || raw.sites.some(s => typeof s.id !== 'string' || !s.id))
    throw Error('Each site needs one row and its own ID');
  const sites = raw.sites.map(s => {
    if (!Array.isArray(s.bytes) || s.bytes.length !== n) throw Error('One value per day for every site');
    const arrived = s.arrived || s.bytes.map((_, d) => d + 1);
    if (arrived.length !== n) throw Error('One arrival per day for every site');
    s.bytes.forEach((v, d) => {
      if (v !== null && !(Number.isSafeInteger(v) && v >= 0)) throw Error('Traffic is a whole number of bytes or null');
      if (v !== null && !source[d]) throw Error('A day without a verified source cannot carry values');
      if (v !== null && !(Number.isSafeInteger(arrived[d]) && arrived[d] > d)) throw Error('A report arrives after its own day');
    });
    const earlier = (s.earlier || []).map(e => ({day: e.day, bytes: e.bytes, arrived: e.arrived})).sort((a, b) => a.day - b.day || a.arrived - b.arrived);
    earlier.forEach((e, k) => {
      if (!Number.isSafeInteger(e.day) || e.day < 0 || e.day >= n || !(Number.isSafeInteger(e.bytes) && e.bytes >= 0) || !(Number.isSafeInteger(e.arrived) && e.arrived > e.day))
        throw Error('An earlier version needs a day, whole bytes and an arrival after its day');
      if (s.bytes[e.day] === null) throw Error('A report that was later withdrawn is not supported. Keep its last version');
      if (e.arrived >= arrived[e.day] || (k && earlier[k - 1].day === e.day && earlier[k - 1].arrived === e.arrived))
        throw Error('Earlier versions arrive before the newest one, each at its own time');
    });
    return {id: s.id, bytes: s.bytes.slice(), arrived: arrived.slice(), earlier};
  }).sort((a, b) => L.cmp(a.id, b.id));
  const rewards = raw.rewards || source;
  if (rewards.length !== n || rewards.some(v => typeof v !== 'boolean')) throw Error('One rewards flag per day');
  const panel = L.freeze({format: FORMAT, kind: raw.kind || 'unknown', provenance: raw.provenance || null, availability, revisionsKept: raw.revisionsKept === true,
    days: raw.days.slice(), source: source.slice(), rewards: rewards.slice(), sites});
  LOADED.add(panel);
  return panel;
}
// Only an object that came out of loadPanel() counts as a panel. A look-alike
// object has skipped every check above, so a run refuses it.
const LOADED = new WeakSet(), isPanel = v => LOADED.has(v);
// Can this panel support a true "what was known that morning" study? Only if
// its arrival times are publication times AND replaced values were kept.
// Otherwise every result from it is a replay of history as later revised.
function basis(panel) {
  const asOf = panel.availability === 'published' && panel.revisionsKept;
  return {availability: panel.availability, revisionsKept: panel.revisionsKept, corrections: L.sum(panel.sites.map(s => s.earlier.length)),
    label: asOf ? 'as-of study' : 'revised-history replay',
    why: asOf ? 'Arrival times are publication times and replaced values were kept.'
      : panel.availability !== 'published' ? 'Arrival times are not publication times, so a decision may be shown a value before it was public.'
      : 'Replaced values were not kept, so a decision may be shown a correction made after it.'};
}

// What was knowable at the start of day t. Later days are not hidden behind a
// flag: they are simply not in the copy. A report that had not arrived yet is
// null, the same as a report that never came.
// A value that was corrected after day t shows as it stood on day t: the
// newest version that had arrived by then.
function asOf(panel, t) {
  if (!Number.isSafeInteger(t) || t < 0 || t > panel.days.length) throw RangeError('No such decision day');
  let late = 0, stale = 0;
  const hidden = [];
  const sites = panel.sites.map(s => {
    const mine = [];
    const bytes = s.bytes.slice(0, t).map((v, d) => {
      if (v !== null && s.arrived[d] > t) { late++; mine.push(d); return null; }
      return v;
    });
    // Oldest first, so the last earlier version that had arrived wins.
    for (const e of s.earlier) if (e.day < t && e.arrived <= t && s.arrived[e.day] > t) { if (bytes[e.day] === null) { late--; stale++; } bytes[e.day] = e.bytes; }
    hidden.push(mine.filter(d => bytes[d] === null));
    return {id: s.id, bytes};
  });
  // `hidden` lists, per site, the days whose report existed but had not arrived.
  // It is knowledge from the future. It is never hashed and never shown to a plan.
  return {t, days: panel.days.slice(0, t), source: panel.source.slice(0, t), sites, late, stale, hidden};
}
// The first morning on which ANY version of a site's report for each day was
// visible (null if there never was one). asOf(panel, t) shows a value for day
// d exactly when this is <= t.
function firstVisible(site) {
  const first = site.bytes.map((v, d) => v === null ? null : site.arrived[d]);
  for (const e of site.earlier) if (first[e.day] !== null && e.arrived < first[e.day]) first[e.day] = e.arrived;
  return first;
}

// The same view as a panel of its own: a file that could have been saved on
// day t. Later days, late reports and later corrections are not in it at all.
// Deciding from this file must give the same hash as deciding from the full
// panel, which is what makes a decision locked in advance checkable later.
function snapshot(panel, t) {
  const view = asOf(panel, t);
  return loadPanel({format: FORMAT, kind: panel.kind, provenance: panel.provenance, availability: panel.availability, revisionsKept: panel.revisionsKept,
    days: view.days, source: view.source, rewards: panel.rewards.slice(0, t),
    sites: panel.sites.map((s, i) => {
      const known = s.earlier.filter(e => e.day < t && e.arrived <= t), bytes = view.sites[i].bytes, arrived = s.arrived.slice(0, t), earlier = [];
      bytes.forEach((v, d) => {
        if (v === null) { arrived[d] = d + 1; return; }
        const older = known.filter(e => e.day === d);
        if (s.arrived[d] <= t) earlier.push(...older);
        else { arrived[d] = older[older.length - 1].arrived; earlier.push(...older.slice(0, -1)); }
      });
      return {id: s.id, bytes, arrived, earlier};
    })});
}

// THE DECISION CLOCK, written out so it can be run and tested.
// A decision for day t is made at 00:00 UTC on day t. With a buffer of one day
// the newest report it may use describes day t-2. It looks back over 56
// verified usage days, t-57 to t-2: 57 elapsed days with the buffer day. A site
// is eligible when a report was visible at the cutoff for every one of the 14
// days t-15 to t-2 AND those 14 days add up to more than zero bytes. A site
// with 14 recorded zeros is complete but not eligible.
function clock(panel, t, cfg = PROTOCOL) {
  const buffer = bufferOf(cfg), h = t - buffer, need = historyNeeded(cfg), day = i => (i >= 0 && i < panel.days.length ? panel.days[i] : null);
  return {decisionDay: day(t), cutoff: day(t) ? day(t) + 'T00:00:00Z' : null, bufferDays: buffer, elapsedDays: need, verifiedUsageDays: need - buffer,
    lookback: [day(t - need), day(h - 1)], eligibilityWindow: [day(h - cfg.window), day(h - 1)], lastHistoryDay: day(h - 1), scored: [day(t), day(t + cfg.window - 1)],
    eligible: 'A report visible at the cutoff for each day of the eligibility window, and more than zero bytes over those days in total.'};
}

// ------------------------------------------------------------ one decision

function shuffle(list, random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const skip = (t, view, why, more = {}) => ({t, asOfDay: view.days[t - 1] || null, ...more, skipped: why});
// Every setting that can change a decision or a score, as plain data. A lock
// and a specification record this, so a number cannot later be computed under
// different settings without the difference being caught.
const settingsOf = cfg => ({window: cfg.window, block: cfg.block, lookbackWeeks: cfg.lookbackWeeks, boardSize: cfg.boardSize, boardsPerDecision: cfg.boardsPerDecision,
  budget: cfg.budget, cost: cfg.cost, price: cfg.price, cut: cfg.cut, draws: cfg.draws, seed: cfg.seed, policies: [...cfg.policies], buffer: bufferOf(cfg),
  missing: cfg.missing || 'zero', extra: Object.entries(cfg.extra || {}).map(([k, f]) => [k, String(f)])});

// The key a saved decision is filed under. It is made from the as-of view and
// the settings, and from nothing else. So a correction that arrives after day
// t cannot change it, and one that arrives before day t always does.
const cacheKey = (view, cfg) => L.digest({days: view.days, source: view.source, sites: view.sites,
  cfg: [cfg.window, cfg.block, cfg.lookbackWeeks, cfg.boardSize, cfg.boardsPerDecision, cfg.budget, cfg.cost, cfg.price, cfg.cut, cfg.draws, cfg.seed, cfg.policies,
    Object.entries(cfg.extra || {}).map(([k, f]) => [k, String(f)]), bufferOf(cfg)]});

function decide(panel, t, cfg = PROTOCOL) {
  // cfg.asOf exists so a test can swap in a broken cut and prove leakCheck fails.
  const view = (cfg.asOf || asOf)(panel, t), set = {cost: cfg.cost, price: cfg.price, cut: cfg.cut};
  // History is the 14 days ending at day h-1. With no buffer h is t.
  const h = t - bufferOf(cfg), lo = h - cfg.window, stamp = {lastHistoryDay: view.days[h - 1] || null, buffer: bufferOf(cfg)};
  // cfg.cache is an optional Map of decisions already made.
  const key = cfg.cache ? cacheKey(view, cfg) : null;
  if (key && cfg.cache.has(key)) return cfg.cache.get(key);
  const policies = {...Object.fromEntries(cfg.policies.map(p => [p, L.POLICIES[p]])), ...(cfg.extra || {})};
  let out, notYetVisible = 0;
  // No silent fallback: a decision that cannot see its whole lookback is not
  // made from a shorter one. (Second review: a 15-day history used to pass.)
  if (lo < 0 || t < historyNeeded(cfg)) out = skip(t, view, 'Fewer than ' + historyNeeded(cfg) + ' days of history before the decision (' + t + ')', stamp);
  else {
    // Eligible: a known value on each of the 14 history days, and some traffic.
    // Nothing after day t is consulted, so a site that later goes quiet or
    // stops reporting is still in the cohort. That is the point.
    // What the decision had to work with is counted on the way, so a date that
    // loses its sites says why.
    const eligible = [];
    let known = 0, complete = 0, newestOnly = 0;
    view.sites.forEach((s, i) => {
      const past = s.bytes.slice(lo, h), gaps = past.filter(v => v === null).length;
      // From the future, so kept out of the hash: reports for these days existed, and arrived too late.
      if (gaps && view.hidden && past.every((v, d) => v !== null || view.hidden[i].includes(lo + d))) notYetVisible++;
      if (gaps === past.length) return;
      known++;
      if (gaps) { if (gaps === 1 && past[past.length - 1] === null) newestOnly++; return; }
      complete++;
      if (S.sum(past) > 0) eligible.push(s);
    });
    const diagnostics = {verifiedDays: view.source.slice(lo, h).filter(Boolean).length, lookbackDays: historyNeeded(cfg) - bufferOf(cfg),
      lookbackVerifiedDays: view.source.slice(h - cfg.lookbackWeeks * cfg.block, h).filter(Boolean).length, known, completeInWindow: complete, eligible: eligible.length,
      lost: {missingDays: known - complete, onlyNewestDayMissing: newestOnly, noTraffic: complete - eligible.length}, usableWeeks: [], boards: 0};
    if (diagnostics.verifiedDays < cfg.window) out = skip(t, view, 'A day in the 14-day history has no verified source', {...stamp, diagnostics});
    else if (eligible.length < cfg.boardSize) out = skip(t, view, 'Fewer than ' + cfg.boardSize + ' eligible sites', {...stamp, diagnostics});
    else {
      const order = shuffle(eligible.map(s => s.id), L.rng(cfg.seed + '|cohort|' + view.days[t - 1]));
      const byId = new Map(view.sites.map(s => [s.id, s])), boards = [], from = Math.max(0, h - cfg.lookbackWeeks * cfg.block);
      for (let b = 0; b < cfg.boardsPerDecision && (b + 1) * cfg.boardSize <= order.length; b++) {
        const ids = order.slice(b * cfg.boardSize, (b + 1) * cfg.boardSize).sort(L.cmp), rows = ids.map(id => byId.get(id));
        // Past weeks, newest first, each lined up weekday for weekday with the
        // days being decided. A week is usable only if every site on this
        // board has all seven days. Weeks 0 and 1 always are.
        const weeks = [];
        for (let j = 0; j < cfg.lookbackWeeks; j++) {
          const days = alignedWeek(t, j, cfg);
          if (Math.min(...days) < 0) break;
          if (days.every(d => view.source[d]) && rows.every(s => days.every(d => s.bytes[d] !== null))) weeks.push(j);
        }
        const week = j => { const days = alignedWeek(t, j, cfg); return rows.map(s => days.map(d => s.bytes[d])); };
        const future = (j, k) => { const x = week(j), y = week(k); return L.board(ids.map((id, i) => ({id, bytes: [...x[i], ...y[i]]}))); };
        // Seasonal naive forecast: each weekday repeats its newest usable value.
        const forecast = L.table(future(0, 0), set);
        // Scenarios: draw week one and week two of the future from the usable
        // past weeks, with replacement. One draw moves every site together, so
        // weekday shape and network-wide swings are kept. Identical draws are
        // counted instead of recomputed.
        const random = L.rng(cfg.seed + '|scenario|' + view.days[t - 1] + '|' + b), pairs = {};
        for (let n = 0; n < cfg.draws; n++) {
          const key = weeks[Math.floor(random() * weeks.length)] + ',' + weeks[Math.floor(random() * weeks.length)];
          pairs[key] = (pairs[key] || 0) + 1;
        }
        // One payoff table per week pair, built once and shared by both scenario methods.
        const made = new Map(), pair = (j, m) => { const k = j + ',' + m; if (!made.has(k)) made.set(k, L.table(future(j, m), set)); return made.get(k); };
        let blended = null, whole = null;
        const scenarios = () => blended || (blended = L.blend(
          Object.keys(pairs).map(k => { const [j, m] = k.split(',').map(Number); return pair(j, m); }), Object.values(pairs)));
        // Exact: every ordered pair (week one, week two) of the usable weeks,
        // each exactly once and with weight one. k weeks give k x k pairs: 4
        // for two weeks, 64 for eight. Nothing here is drawn at random.
        const exact = () => whole || (whole = L.blend(weeks.flatMap(j => weeks.map(m => pair(j, m)))));
        const context = {ids, trailing: rows.map(s => S.sum(s.bytes.slice(lo, h))), forecast, budget: cfg.budget, set, scenarios, exact};
        const plans = {}, failed = {};
        for (const [name, policy] of Object.entries(policies)) {
          try { const g = policy(context); L.checkPlan(g, ids.length, cfg.budget); plans[name] = g; }
          catch (e) { failed[name] = String(e.message || e); }
        }
        boards.push({ids, plans, failed,
          // Every daily value this board's plans could have used, as one fingerprint.
          // Two histories with the same totals and different days get different ones.
          inputs: L.digest({days: view.days.slice(from, h), rows: rows.map(s => s.bytes.slice(from, h))}),
          features: {trailingBytes: S.sum(context.trailing), forecastBytes: S.sum(forecast.map(s => s.demand)), forecastDays: alignedWeek(t, 0, cfg), weeks, pairs, exactPairs: weeks.length * weeks.length}});
      }
      diagnostics.usableWeeks = boards.map(b => b.features.weeks.length); diagnostics.boards = boards.length;
      // `roster` fingerprints everyone who was eligible, not only those drawn onto a board.
      out = {t, asOfDay: view.days[t - 1], ...stamp, eligible: eligible.length, roster: L.digest(eligible.map(s => s.id).sort(L.cmp)), diagnostics, boards};
    }
  }
  // The hash covers only what could be known on day t. `unseen` counts reports
  // and corrections that arrived later. Those counts come from the future, so
  // they sit outside the hash: a decision locked on the day and the same
  // decision replayed a year later must carry the same hash. A window where
  // no decision was made hid nothing from a decision, so it counts none.
  // notYetVisible is different: it is the number of sites whose 14 days were
  // all reported in the end but not all in time, and it matters most exactly
  // when no decision could be made.
  const made = Array.isArray(out.boards);
  const frozen = L.freeze({...out, hash: L.digest(out), unseen: {late: made ? view.late || 0 : 0, stale: made ? view.stale || 0 : 0, notYetVisible}});
  if (key) cfg.cache.set(key, frozen);
  return frozen;
}

// ------------------------------------------------------------ scoring

// What to do with a scored site-day that has no report. The first is the
// rule used for every headline figure. The others exist to show how much the
// answer depends on it.
//   zero   no recorded traffic that day (the site still pays its cost)
//   carry  the value the same weekday had in the week before the decision
//   drop   leave the whole site out of the score. This looks at the future to
//          choose sites, so it is a sensitivity check and never a headline.
const MISSING = Object.freeze(['zero', 'carry', 'drop']);

// ONE cohort per rule. Everything scored under a rule (served traffic,
// site-days, the day-21 follow-up) reads these rows and no others.
//   rows   one row per kept site: the next `days` days with gaps filled by the rule
//   keep   which of the board's sites are in. Only 'drop' removes any
// Dropping a site also drops its grant, so the HNT promised no longer matches
// across plans. A comparison at equal budgets does not exist under 'drop'.
function cohort(panel, decision, board, cfg = PROTOCOL, days = cfg.window) {
  const rule = cfg.missing || 'zero', t = decision.t, byId = cohort.index(panel);
  if (!MISSING.includes(rule)) throw Error('Missing days are scored as one of: ' + MISSING.join(', '));
  const before = rule === 'carry' ? new Map(asOf(panel, t).sites.map(s => [s.id, s.bytes])) : null, last = alignedWeek(t, 0, cfg);
  let missing = 0;
  // A site-day with no report is scored as no recorded traffic. The site is
  // not assumed to have shut down: it still pays its cost while it has cash.
  const fill = (id, d) => { if (d < cfg.window) missing++; return rule === 'carry' ? (before.get(id)[last[d % cfg.block]] ?? 0) : 0; };
  const raw = board.ids.map(id => byId.get(id).bytes.slice(t, t + days));
  const keep = raw.map(r => rule !== 'drop' || r.slice(0, cfg.window).every(v => v !== null));
  const rows = board.ids.map((id, i) => ({id, bytes: raw[i].map((v, d) => v === null ? fill(id, d) : v)})).filter((_, i) => keep[i]);
  return {rule, rows, keep, missing, dropped: keep.filter(k => !k).length};
}
const indexes = new WeakMap();
cohort.index = panel => { if (!indexes.has(panel)) indexes.set(panel, new Map(panel.sites.map(s => [s.id, s]))); return indexes.get(panel); };

function score(panel, decision, cfg = PROTOCOL) {
  const {hash, unseen, ...body} = decision;
  if (L.digest(body) !== hash) throw Error('This decision was changed after it was frozen');
  if (decision.skipped) return {t: decision.t, state: 'skipped', why: decision.skipped};
  const t = decision.t, end = t + cfg.window, set = {cost: cfg.cost, price: cfg.price, cut: cfg.cut};
  if (end > panel.days.length) return {t, state: 'unfinished', why: 'The scoring window is not over'};
  const period = {t, from: panel.days[t], to: panel.days[end - 1]};
  if (panel.source.slice(t, end).some(ok => !ok)) return {...period, state: 'unscoreable', why: 'A day in the scoring window has no verified source'};
  const boards = decision.boards.map(b => {
    const {rows, keep, missing, dropped} = cohort(panel, decision, b, cfg);
    if (!rows.length) return {missing, dropped, failed: Object.keys(b.failed), results: {}};
    const actual = L.board(rows), results = {};
    for (const [name, grants] of Object.entries(b.plans)) results[name] = L.realized(actual, grants.filter((_, i) => keep[i]), set);
    results.hindsight = L.realized(actual, L.solve(L.table(actual, set), cfg.budget), set);
    return {missing, dropped, failed: Object.keys(b.failed), results};
  });
  return {...period, state: 'scored', boards};
}

// What the scored days of one decision were made of. A recorded zero, a
// missing report, a day with no usage source and a day with no rewards source
// are four different things, and are counted apart.
function accounting(panel, decision, cfg = PROTOCOL) {
  if (decision.skipped) return null;
  const t = decision.t, end = Math.min(t + cfg.window, panel.days.length), byId = new Map(panel.sites.map(s => [s.id, s]));
  const out = {siteDays: 0, reported: 0, recordedZero: 0, noReport: 0, noUsageSource: 0, sitesWithGap: 0, sites: 0,
    daysWithoutUsageSource: panel.source.slice(t, end).filter(ok => !ok).length, daysWithoutRewardsSource: panel.rewards.slice(t, end).filter(ok => !ok).length};
  for (const b of decision.boards) for (const id of b.ids) {
    let gap = false;
    byId.get(id).bytes.slice(t, end).forEach((v, d) => {
      out.siteDays++;
      if (!panel.source[t + d]) out.noUsageSource++;
      else if (v === null) { out.noReport++; gap = true; }
      else { out.reported++; if (v === 0) out.recordedZero++; }
    });
    out.sites++; if (gap) out.sitesWithGap++;
  }
  return out;
}
// The same frozen decisions scored under each rule for missing days. Returns
// the pooled gap to equal shares in GB, so the effect of the rule is one number.
function sensitivity(panel, steps, cfg = PROTOCOL) {
  const rows = {};
  for (const rule of MISSING) {
    const totals = {};
    let boards = 0, missing = 0, dropped = 0;
    for (const s of steps) {
      if (!s.outcome || s.outcome.state !== 'scored') continue;
      for (const b of score(panel, s.decision, {...cfg, missing: rule}).boards) {
        missing += b.missing; dropped += b.dropped;
        if (!b.results.equal) continue;
        boards++;
        for (const [name, r] of Object.entries(b.results)) {
          const x = totals[name] || (totals[name] = {servedBytes: 0, demandBytes: 0, vsEqualBytes: 0, vsNoneBytes: 0, same: true});
          x.servedBytes += r.servedBytes; x.demandBytes += r.demandBytes; x.vsEqualBytes += r.servedBytes - b.results.equal.servedBytes;
          x.vsNoneBytes += r.servedBytes - b.results.none.servedBytes;
          if (Math.abs(r.scheduled - b.results.equal.scheduled) > 1e-9) x.same = false;
        }
      }
    }
    // equalBudget is false when a plan and equal shares no longer promise the
    // same HNT on every board, which is what dropping a site does. The gap in
    // GB is still shown, but it is not a like-for-like comparison.
    rows[rule] = {boards, missingSiteDays: missing, sitesDropped: dropped, policies: Object.fromEntries(Object.entries(totals).map(([k, x]) =>
      [k, {pooledShare: x.demandBytes ? 100 * x.servedBytes / x.demandBytes : null, vsEqualGb: x.vsEqualBytes / 1e9, vsNoneGb: x.vsNoneBytes / 1e9, equalBudget: x.same}]))};
  }
  return rows;
}

// Which days get a decision.
//   cfg.calendar  the decision dates, written out. Required for real history:
//                 research/calendar.js MANIFEST is the one list, and the
//                 protocol, the calendar and this harness all read it.
//   cfg.exposed   dates among them whose scored days the project has already
//                 looked at. They are run and reported apart.
// Without a calendar (made-up panels only) decisions step forward every 14
// days and the last few windows are held back.
function schedule(panel, cfg = PROTOCOL) {
  const need = historyNeeded(cfg);
  if (cfg.calendar) {
    const seen = cfg.exposed || [], stray = seen.filter(d => !cfg.calendar.includes(d));
    if (stray.length) throw Error('Exposed dates must be on the calendar: ' + stray.join(', '));
    const at = cfg.calendar.map(date => {
      const t = panel.days.indexOf(date);
      if (t < 0) throw Error('Decision date ' + date + ' is not in the panel (' + panel.days[0] + ' to ' + panel.days[panel.days.length - 1] + '). No other date is used in its place.');
      if (t < need) throw Error('Decision date ' + date + ' has ' + t + ' days of history before it and needs ' + need + '. No other date is used in its place.');
      return t;
    });
    if (at.some((t, i) => i && t - at[i - 1] < cfg.window)) throw Error('Decision dates must be in order and at least ' + cfg.window + ' days apart');
    return {development: at.filter((_, i) => !seen.includes(cfg.calendar[i])), exposed: at.filter((_, i) => seen.includes(cfg.calendar[i])), final: []};
  }
  if (panel.kind === 'history') throw Error('Real history needs an explicit calendar of decision dates (research/calendar.js MANIFEST). Nothing was scheduled.');
  const ts = [];
  for (let t = need; t + cfg.window <= panel.days.length; t += cfg.window) ts.push(t);
  // A final block is only held back when at least as many windows are left to develop on.
  const held = ts.length >= 2 * cfg.finalWindows ? cfg.finalWindows : 0;
  return {development: ts.slice(0, ts.length - held), exposed: [], final: ts.slice(ts.length - held)};
}

// The first reserved evaluation day. A development run must never score it.
const RESERVED_FROM = require('./protocol.json').evaluation.decisions[0], RESERVED_TO = require('./protocol.json').evaluation.persistenceThrough;
const reserved = panel => panel.days.some(d => d >= RESERVED_FROM && d <= RESERVED_TO);

// Why a step has nothing to compare, or null if it has.
function empty(step) {
  const d = step.decision, o = step.outcome;
  if (d.skipped) {
    const x = d.diagnostics;
    return d.skipped + (x ? ' (' + x.eligible + ' eligible of ' + x.known + ' sites with any report; ' + x.lost.missingDays + ' lacked a day, ' + x.lost.onlyNewestDayMissing + ' of them only the newest day; ' +
      d.unseen.notYetVisible + ' had reported every day, but not in time)' : '');
  }
  if (!o || o.state !== 'scored') return o ? o.why : 'not scored';
  return o.boards.some(b => b.results.equal && b.results.none) ? null : 'no board had both plans to compare';
}

function walk(panel, cfg = PROTOCOL) {
  if (panel.kind === 'history' && reserved(panel))
    throw Error('This panel reaches into the reserved evaluation days (from ' + RESERVED_FROM + '). A development run must end the day before. Export a shorter panel. Nothing was scored.');
  const plan = schedule(panel, cfg);
  const run = (ts, scored) => ts.map(t => { const decision = decide(panel, t, cfg); return {date: panel.days[t], decision, outcome: scored ? score(panel, decision, cfg) : null}; });
  const development = run(plan.development, true), exposed = run(plan.exposed, true), final = run(plan.final, !!cfg.openFinal);
  // On real history a date with nothing to compare stops the run. Averaging
  // over the dates that happened to work would hide the ones that did not.
  if (panel.kind === 'history' || cfg.strict) {
    const none = [...development, ...exposed].map(s => ({date: s.date, why: empty(s)})).filter(x => x.why);
    if (none.length) throw Error('No usable comparison on ' + none.length + ' of ' + (development.length + exposed.length) + ' decision dates. Nothing was reported.\n' +
      none.map(x => '  ' + x.date + ': ' + x.why).join('\n') + (bufferOf(cfg) ? '' : '\nThe clock in use needs yesterday\'s reports at midnight (buffer 0). See research/PROTOCOL-AMENDMENT-DRAFT.md.'));
  }
  return {protocol: {...cfg, extra: undefined, asOf: undefined, policies: [...cfg.policies]}, schedule: plan, finalOpened: !!cfg.openFinal, development, exposed, final,
    summary: {development: summarize(development, cfg), exposed: exposed.length ? summarize(exposed, cfg) : null, final: cfg.openFinal ? summarize(final, cfg) : null}};
}

// ------------------------------------------------------------ summary

const METRICS = {
  share: r => r.share, servedGb: r => r.servedBytes / 1e9, live: r => r.live, scheduled: r => r.scheduled, paid: r => r.paid,
  closures: r => r.closures, firstMorning: r => r.firstMorning,
};
function percentile(sorted, p) { return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)))]; }

// Every comparison is paired: the same board, the same realized 14 days, two
// plans. Board results are averaged inside a period first, then periods are
// compared, so one unusual fortnight counts once.
function summarize(steps, cfg = PROTOCOL) {
  const scored = steps.filter(s => s.outcome && s.outcome.state === 'scored');
  const names = [...new Set(scored.flatMap(s => s.outcome.boards.flatMap(b => Object.keys(b.results))))];
  const counts = {decisions: steps.length, scored: scored.length,
    skipped: steps.filter(s => s.decision.skipped).map(s => ({asOfDay: s.decision.asOfDay, why: s.decision.skipped})),
    unscoreable: steps.filter(s => s.outcome && s.outcome.state === 'unscoreable').map(s => ({from: s.outcome.from, why: s.outcome.why})),
    boards: L.sum(scored.map(s => s.outcome.boards.length)),
    missingSiteDays: L.sum(scored.flatMap(s => s.outcome.boards.map(b => b.missing))),
    lateReportsHidden: L.sum(steps.map(s => s.decision.unseen ? s.decision.unseen.late : 0)),
    correctionsHidden: L.sum(steps.map(s => s.decision.unseen ? s.decision.unseen.stale : 0)),
    failedPolicyRuns: L.sum(scored.flatMap(s => s.outcome.boards.map(b => b.failed.length)))};
  const policies = {};
  for (const name of names) {
    const periods = scored.map(s => {
      const cells = s.outcome.boards.filter(b => b.results[name] && b.results.equal && b.results.none)
        .map(b => ({r: b.results[name], e: b.results.equal, z: b.results.none, h: b.results.hindsight}));
      const avg = f => L.mean(cells.map(f));
      // Exact pooled bytes for the date: every board's (plan - equal shares), added before anything is averaged.
      const pooledBytes = Paired.pooled(cells.map(c => [c.r.servedBytes, c.e.servedBytes]));
      return {from: s.outcome.from, boards: cells.length, pooledVsEqualBytes: String(pooledBytes), pooledVsEqualGb: Paired.gb(pooledBytes), won: Paired.sign(pooledBytes),
        ...Object.fromEntries(Object.entries(METRICS).map(([k, f]) => [k, avg(c => f(c.r))])),
        vsEqualGb: avg(c => (c.r.servedBytes - c.e.servedBytes) / 1e9), vsEqualPoints: avg(c => c.r.share - c.e.share),
        vsEqualLive: avg(c => c.r.live - c.e.live), extraGb: avg(c => (c.r.servedBytes - c.z.servedBytes) / 1e9),
        regretPoints: avg(c => c.h.share - c.r.share),
        boardsAhead: cells.filter(c => c.r.servedBytes > c.e.servedBytes).length, boardsBehind: cells.filter(c => c.r.servedBytes < c.e.servedBytes).length};
    }).filter(p => p.boards);
    const points = periods.map(p => p.vsEqualPoints), gb = periods.map(p => p.vsEqualGb);
    // Percentile bootstrap over periods. It treats periods as interchangeable,
    // which is generous when there are few of them. Read it as a rough range.
    const random = L.rng(cfg.seed + '|bootstrap|' + name), draws = [];
    for (let i = 0; i < 2000 && points.length > 1; i++) draws.push(L.mean(points.map(() => points[Math.floor(random() * points.length)])));
    draws.sort((a, b) => a - b);
    const extraGb = L.sum(periods.map(p => p.extraGb * p.boards)), paid = L.sum(periods.map(p => p.paid * p.boards)), sched = L.sum(periods.map(p => p.scheduled * p.boards));
    policies[name] = {periods,
      ...Object.fromEntries([...Object.keys(METRICS), 'extraGb', 'regretPoints', 'vsEqualLive'].map(k => [k, L.mean(periods.map(p => p[k]))])),
      vsEqualPoints: L.spread(points), vsEqualGb: L.spread(gb),
      interval95: draws.length ? [percentile(draws, 0.025), percentile(draws, 0.975)] : null,
      // A date is ahead or behind on POOLED bytes, the same rule the reserved
      // run uses (research/paired.js). The mean of board percentages above is
      // still shown, but it no longer decides a win: a small board that gains
      // a lot in percent could outvote a large board that lost more traffic.
      pooledVsEqualGb: Paired.gb(periods.reduce((a, p) => a + BigInt(p.pooledVsEqualBytes), 0n)),
      periodsAhead: periods.filter(p => p.won > 0).length, periodsBehind: periods.filter(p => p.won < 0).length,
      periodsAheadOnMeanShare: points.filter(v => v > 1e-9).length, periodsBehindOnMeanShare: points.filter(v => v < -1e-9).length,
      boardsAhead: L.sum(periods.map(p => p.boardsAhead)), boardsBehind: L.sum(periods.map(p => p.boardsBehind)),
      worstPeriod: periods.length ? periods.reduce((w, p) => p.vsEqualPoints < w.vsEqualPoints ? p : w) : null,
      // Spending efficiency, kept apart from traffic preserved.
      gbPerPaidHnt: paid > 0 ? extraGb / paid : null, gbPerScheduledHnt: sched > 0 ? extraGb / sched : null};
    if (policies[name].worstPeriod) policies[name].worstPeriod = {from: policies[name].worstPeriod.from, vsEqualPoints: policies[name].worstPeriod.vsEqualPoints};
  }
  return {counts, policies};
}

// ------------------------------------------------------------ leakage

// A copy of the panel in which every record a decision at day t must not see
// has been changed: all values from day t on, and earlier reports that had
// not arrived yet.
// It also plants corrections: about one known past value in nine is replaced
// by a different number that arrives after day t, with the original kept as
// the earlier version. A decision at day t must still read the original.
function scramble(panel, t) {
  const n = panel.days.length, after = Math.max(t + 3, n + 5);
  return loadPanel({format: FORMAT, kind: panel.kind, availability: panel.availability, revisionsKept: panel.revisionsKept,
    days: panel.days, source: panel.source.map((ok, d) => d >= t ? true : ok), rewards: panel.rewards.map((ok, d) => d >= t ? !ok : ok),
    sites: panel.sites.map((s, i) => {
      // A value is corrected here if it was known on day t and has not been corrected already.
      const fix = d => d < t && s.bytes[d] !== null && s.arrived[d] <= t && (d + i) % 9 === 0;
      return {id: s.id,
        bytes: s.bytes.map((v, d) => d >= t ? (v === null ? 1e9 + 7 * d + i : (d + i) % 5 === 0 ? null : v * 3 + 1e6 + d)
          : v !== null && s.arrived[d] > t ? v * 2 + 11 : fix(d) ? v * 2 + 13 : v),
        arrived: s.arrived.map((a, d) => d >= t ? d + 1 : s.bytes[d] !== null && a > t ? Math.max(a + 2, after + 1) : fix(d) ? after : a),
        earlier: [...s.earlier.filter(e => e.day < t).map(e => e.arrived > t ? {...e, bytes: e.bytes * 2 + 17} : e),
          ...s.bytes.map((v, d) => fix(d) ? {day: d, bytes: v, arrived: s.arrived[d]} : null).filter(Boolean)]};
    })});
}
// Rewrite the future, decide again, and compare. Returns every place where a
// decision moved. An empty list is the pass. `extra` policies are included, so
// a policy that cheats is named here.
function leakCheck(panel, cfg = PROTOCOL) {
  const plan = schedule(panel, cfg), leaks = [];
  for (const t of [...plan.development, ...plan.exposed, ...plan.final]) {
    const a = decide(panel, t, cfg), b = decide(scramble(panel, t), t, cfg);
    if (a.hash === b.hash) continue;
    // A saved decision must be filed under the same key before and after.
    if (cfg.cache && cacheKey((cfg.asOf || asOf)(panel, t), cfg) !== cacheKey((cfg.asOf || asOf)(scramble(panel, t), t), cfg)) leaks.push({t, part: 'cache key'});
    if (!!a.skipped !== !!b.skipped || a.eligible !== b.eligible || L.digest((a.boards || []).map(x => x.ids)) !== L.digest((b.boards || []).map(x => x.ids))) {
      leaks.push({t, part: 'cohort'}); continue;
    }
    const found = leaks.length;
    a.boards.forEach((x, i) => {
      const y = b.boards[i];
      if (L.digest(x.features) !== L.digest(y.features)) leaks.push({t, board: i, part: 'features'});
      for (const name of new Set([...Object.keys(x.plans), ...Object.keys(y.plans), ...Object.keys(x.failed), ...Object.keys(y.failed)]))
        if (L.digest([x.plans[name], x.failed[name]]) !== L.digest([y.plans[name], y.failed[name]])) leaks.push({t, board: i, part: name});
    });
    // The hashes differ, so something moved, even if no part above owns up to it.
    if (leaks.length === found) leaks.push({t, part: 'decision record'});
  }
  return {decisions: plan.development.length + plan.exposed.length + plan.final.length, leaks};
}

module.exports = {PROTOCOL, FORMAT, FORMATS, AVAILABILITY, MISSING, clock, loadPanel, isPanel, basis, asOf, firstVisible, snapshot, cacheKey, settingsOf, historyNeeded, alignedWeek, decide, cohort, score, accounting, sensitivity, schedule, walk, summarize,
  scramble, leakCheck};
