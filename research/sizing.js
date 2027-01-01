#!/usr/bin/env node
/* The price-sizing experiment, `sizing-1`. Read research/SIZING-DESIGN.md
   first: it was written before this file and it is the specification.

     node research/sizing.js rehearse [seed]      invented traffic and prices

   One question: is the loss under recorded prices explained by sizing grants
   for a price that never occurred? Three arms on the same boards, all valued
   at the recorded daily price of each scored day:

     baseline   equal shares
     candidate  the planned allocation sized at the fixed $2 planning price
     lastPrice  the same planner sized at ONE constant price: the recorded
                price of day t-2, the last day of the plan's own history

   Nothing here has boards, grants or a ledger of its own. research/compare.js
   makes the two existing arms, this file adds one grant vector per board from
   a second run of the same planner, and the same commitment and replay follow.

   REAL DEVELOPMENT RECORDS ARE REFUSED unless research/experiments.json holds
   an entry for this experiment and this exact design file. It holds none. */
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const L = require('./lib.js'), W = require('./walkforward.js'), E = require('./evaluate.js'), D = require('./development.js'), X = require('./compare.js');
const NAME = 'sizing-1', DESIGN = path.join(__dirname, 'SIZING-DESIGN.md'), RECORD = path.join(__dirname, 'experiments.json');
const ASSUMPTION = 'REVISED-HISTORY ASSUMPTION: the recorded price of day t-2 is treated as known at 00:00 UTC on day t. No publication time has been verified.';
const designSha = () => crypto.createHash('sha256').update(fs.readFileSync(DESIGN)).digest('hex');

// Is this experiment authorized on real development records? Only by an entry that names it and the design file as it is now.
function authorized(file = RECORD, design = designSha()) {
  if (!fs.existsSync(file)) return null;
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!r || r.format !== 'signal-experiments-1' || !Array.isArray(r.authorized)) throw Error('The experiments record cannot be read. Nothing was run.');
  return r.authorized.find(a => a && a.experiment === NAME && a.design === design && typeof a.actor === 'string' && a.actor && /^\d{4}-\d\d-\d\d$/.test(a.date)) || null;
}

const usable = v => typeof v === 'number' && Number.isFinite(v) && v > 0;

// The two-arm frame from the shared path, plus the last-price grant vector for every board.
function frame(panel, priceOf, config = D.CONFIG) {
  const base = X.frame(panel, config), cfg = config.cfg;
  const dates = base.dates.map(d => {
    const day = panel.days[d.t - 1 - cfg.buffer], price = priceOf.get(day);
    if (day !== d.asOf) throw Error('The last history day of ' + d.date + ' is not day t-2. Nothing was compared.');
    if (!usable(price)) return {...d, planning: {lastPrice: {day, price: null}}, unavailable: {lastPrice: 'No recorded price for ' + day + ', the last history day. The last-price plan cannot be sized. No older price is used.'}};
    // The same planner, the same view of history, one different number.
    const again = W.decide(panel, d.t, {...cfg, price});
    if (!again.boards || again.boards.length !== d.boards.length) throw Error('Sizing at another price changed the boards of ' + d.date + '. Nothing was compared.');
    const boards = d.boards.map((b, k) => {
      const other = again.boards[k], plan = other.plans[config.candidate];
      if (L.digest(other.ids) !== L.digest(b.sites)) throw Error('Sizing at another price changed the sites on a board of ' + d.date + '. Nothing was compared.');
      if (!Array.isArray(plan) || config.candidate in (other.failed || {})) throw Error('Board ' + b.id + ' of ' + d.date + ' has no plan for the last-price arm. Nothing was compared.');
      return {...b, grants: {...b.grants, lastPrice: [...plan]}};
    });
    return {...d, boards, planning: {lastPrice: {day, price}}};
  });
  return X.validate({...base, roles: ['lastPrice'], dates}, config);
}

const PAIRS = {sizing: ['lastPrice', 'candidate'], lastPriceVsEqual: ['lastPrice', 'baseline'], twoDollarVsEqual: ['candidate', 'baseline']};
const big = list => list.reduce((a, b) => a + BigInt(b), 0n), gb = v => Number(v) / 1e9;

function run(panel, priceOf, {config = D.CONFIG, dir, record = RECORD} = {}) {
  if (panel.kind === 'history' && !authorized(record)) throw Error('The price-sizing experiment is not authorized on real development records. research/experiments.json has no entry for ' + NAME + ' and this design. Fixtures only. Nothing was run.');
  const cfg = config.cfg, made = frame(panel, priceOf, config);
  const where = dir || (panel.kind === 'history' ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'signal-sizing-')));
  const committed = X.commit(made, panel, where, config), daily = {kind: 'daily', prices: priceOf};
  const replays = Object.fromEntries(Object.entries(PAIRS).map(([k, pair]) => [k, X.replay(panel, made, committed, daily, config, pair)]));
  // ONE matched set: the dates every arm could be sized and valued on.
  const matched = made.dates.map(d => d.date).filter(date => Object.values(replays).every(r => r.population.dates.includes(date)));
  const leftOut = made.dates.filter(d => !matched.includes(d.date)).map(d => ({date: d.date, why: Object.values(replays).map(r => r.dates.find(x => x.date === d.date)).find(x => x.state !== 'scored').why}));
  const contrast = r => {
    const rows = r.rows.filter(x => matched.includes(x.date)), dates = r.dates.filter(d => matched.includes(d.date)), pooled = big(dates.map(d => d.bytes));
    const diff = x => BigInt(x.candidateBytes) - BigInt(x.equalBytes), carry = big(rows.map(x => BigInt(x.carryCandidateBytes) - BigInt(x.carryEqualBytes)));
    const byWeeks = {};
    for (const x of rows) { const k = byWeeks[x.weeks] || (byWeeks[x.weeks] = {usableWeeks: x.weeks, boards: 0, bytes: 0n}); k.boards++; k.bytes += diff(x); }
    const ranked = [...rows].sort((a, b) => b.demandBytes - a.demandBytes || L.cmp(a.board, b.board)), top = Math.ceil(rows.length / 10);
    return {pair: r.pair, dates: dates.length, boards: rows.length, pooledGb: gb(pooled), datesAhead: dates.filter(d => BigInt(d.bytes) > 0n).length, datesLevel: dates.filter(d => BigInt(d.bytes) === 0n).length, datesBehind: dates.filter(d => BigInt(d.bytes) < 0n).length,
      byDate: dates.map(d => ({date: d.date, gb: gb(BigInt(d.bytes)), boardsAhead: d.boardsAhead, boardsBehind: d.boardsBehind})),
      leaveOneDateOutGb: dates.length > 1 ? [Math.min(...dates.map(d => gb(pooled - BigInt(d.bytes)))), Math.max(...dates.map(d => gb(pooled - BigInt(d.bytes))))] : null,
      signHoldsWithoutAnyOneDate: dates.length > 1 && pooled !== 0n ? dates.every(d => (pooled - BigInt(d.bytes) > 0n) === (pooled > 0n) && pooled - BigInt(d.bytes) !== 0n) : null,
      byUsableWeeks: Object.values(byWeeks).sort((a, b) => a.usableWeeks - b.usableWeeks).map(k => ({usableWeeks: k.usableWeeks, boards: k.boards, gb: gb(k.bytes)})),
      withoutTopTenthByDemand: {boardsLeftOut: top, gb: gb(big(ranked.slice(top).map(diff)))}, withMissingReportsCarriedGb: gb(carry)};
  };
  // Per arm, over the matched set. Each arm's own totals come from a replay in which it is one side of the pair.
  const side = (key, which) => {
    const dates = replays[key].dates.filter(d => matched.includes(d.date)), sum = f => L.sum(dates.map(f)), boards = dates.length * cfg.boardsPerDecision;
    const served = sum(d => d[which].bytes) / 1e9, none = sum(d => d.none.bytes) / 1e9, demand = sum(d => d.demandBytes) / 1e9, paid = sum(d => d[which].paidHnt), scheduled = boards * cfg.budget;
    return {scheduledHnt: scheduled, paidHnt: paid, unpaidHnt: scheduled - paid, usdDisbursed: sum(d => d[which].usdDisbursed), servedGb: served, shareOfDemand: demand ? served / demand : null,
      gbOverNoGrants: served - none, gbOverNoGrantsPerPaidHnt: X.perPaid(served - none, paid), sitesOpenDay14PerBoard: boards ? sum(d => d[which].sitesOpenDay14) / boards : null, siteDaysOpen: sum(d => d[which].siteDaysOpen)};
  };
  const shape = role => { const b = made.dates.filter(d => matched.includes(d.date)).flatMap(d => d.boards.map(x => x.grants[role])); return {meanFundedSites: b.length ? L.mean(b.map(g => g.filter(v => v > 0).length)) : null, meanLargestGrantHnt: b.length ? L.mean(b.map(g => Math.max(...g))) : null}; };
  return {report: 'signal-price-sizing', experiment: NAME, design: designSha(), measured: panel.kind === 'history', assumption: ASSUMPTION, commitment: committed.sha,
    config: {name: config.name, digest: D.digestOf(config), planningPrice: cfg.price, budget: cfg.budget},
    matched: {dates: matched, count: matched.length, of: made.dates.length, boards: matched.length * cfg.boardsPerDecision, leftOut},
    planningPrices: made.dates.map(d => ({date: d.date, day: d.planning.lastPrice.day, price: d.planning.lastPrice.price})),
    arms: {equal: {...side('twoDollarVsEqual', 'baseline'), ...shape('baseline')}, twoDollarPlan: {...side('twoDollarVsEqual', 'candidate'), ...shape('candidate')},
      lastPricePlan: matched.length ? {...side('sizing', 'candidate'), ...shape('lastPrice')} : null},
    contrasts: Object.fromEntries(Object.entries(replays).map(([k, r]) => [k, contrast(r)])),
    reading: 'Exploratory. Development dates already used to study this candidate. No causal, commercial, profitability, investment or national-coverage claim. It changes no benchmark, default, protocol or reserved candidate.'};
}

// Invented traffic and an invented price path that stays below $2, as the recorded ones did. One day has no price, to exercise the missing rule.
function rehearse(seed = 1, options = {}) {
  const F = require('./fixtures.js'), raw = F.makePanel(seed, {sites: 900, weeks: 43, gapDay: -1, start: '2025-12-08', ...options});
  raw.provenance = {...raw.provenance, label: 'MADE-UP PANEL FOR REHEARSAL', identity: 'rehearsal-identity-' + seed};
  const panel = W.loadPanel(raw), next = L.rng('made-up-prices|' + seed);
  let p = 1.2;
  const prices = new Map(panel.days.map(day => { p = Math.min(1.95, Math.max(0.2, p * (0.92 + 0.16 * next()))); return [day, Math.round(p * 1e4) / 1e4]; }));
  prices.set('2026-03-29', null);
  return {panel, prices, result: run(panel, prices)};
}

const f = (v, d = 2) => v === null || v === undefined ? 'not defined' : Number(v).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const signed = (v, d = 2) => v === null || v === undefined ? 'not defined' : (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v), d);
const row = cells => '| ' + cells.join(' | ') + ' |', table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
function markdown(r) {
  const a = r.arms, c = r.contrasts, m = r.matched, line = (label, x) => x ? [label, f(x.scheduledHnt, 0), f(x.paidHnt), f(x.unpaidHnt), '$' + f(x.usdDisbursed), f(x.servedGb), f(100 * x.shareOfDemand) + '%', f(x.gbOverNoGrants), f(x.gbOverNoGrantsPerPaidHnt), f(x.sitesOpenDay14PerBoard), f(x.siteDaysOpen, 0), f(x.meanFundedSites, 1), f(x.meanLargestGrantHnt, 1)] : [label, ...Array(12).fill('unavailable')];
  return ['# Price-sizing experiment (' + r.experiment + ')', '', r.measured ? '**MEASURED traffic and prices, SIMULATED outcomes.** Exploratory.' : '**SIMULATED. Invented traffic and invented prices.** This shows that the method runs. It says nothing about the network.', '',
    '**' + r.assumption + '**', '', '**' + m.count + ' of ' + m.of + ' dates** are in the one matched set (' + m.boards + ' boards). Every figure below is over those dates.' + (m.leftOut.length ? ' Left out: ' + m.leftOut.map(x => x.date + ' (' + x.why + ')').join('; ') : ''), '',
    table(['Arm', 'HNT scheduled', 'HNT paid', 'HNT unpaid', 'Dollars disbursed', 'GB served', 'Share of demand', 'GB over no grants', 'GB over no grants per paid HNT', 'Sites open on day 14, per board', 'Site-days open', 'Funded sites per board', 'Largest grant, HNT'],
      [line('Equal shares', a.equal), line('$' + f(r.config.planningPrice) + ' plan', a.twoDollarPlan), line('Last-price plan', a.lastPricePlan)]), '',
    table(['Contrast, valued at recorded daily prices', 'Pooled GB', 'Dates ahead / level / behind', 'Each date left out in turn, GB', 'Sign holds without any one date', 'Without the top tenth of boards by demand, GB', 'Missing reports carried, GB'],
      [['Last-price plan − $2 plan (the sizing effect)', c.sizing], ['Last-price plan − equal shares', c.lastPriceVsEqual], ['$2 plan − equal shares', c.twoDollarVsEqual]].map(([label, x]) =>
        [label, signed(x.pooledGb), x.datesAhead + ' / ' + x.datesLevel + ' / ' + x.datesBehind, x.leaveOneDateOutGb ? signed(x.leaveOneDateOutGb[0]) + ' to ' + signed(x.leaveOneDateOutGb[1]) : 'not defined', x.signHoldsWithoutAnyOneDate === null ? 'not defined' : x.signHoldsWithoutAnyOneDate ? 'yes' : 'no', signed(x.withoutTopTenthByDemand.gb), signed(x.withMissingReportsCarriedGb)])), '',
    table(['Decision', 'Planning price day', 'Planning price', 'Sizing effect, GB', 'Last-price − equal, GB', '$2 plan − equal, GB'], r.planningPrices.map(p => { const at = k => { const d = c[k].byDate.find(x => x.date === p.date); return d ? signed(d.gb) : 'unavailable'; };
      return [p.date, p.day, p.price === null ? 'none recorded' : '$' + f(p.price, 4), at('sizing'), at('lastPriceVsEqual'), at('twoDollarVsEqual')]; })), '',
    table(['Usable weeks of history', 'Boards', 'Sizing effect, GB'], c.sizing.byUsableWeeks.map(k => [k.usableWeeks, k.boards, signed(k.gb)])), '', r.reading, ''].join('\n');
}

if (require.main === module) {
  try {
    const [cmd, arg] = process.argv.slice(2);
    if (cmd !== 'rehearse') throw Error('Usage: node research/sizing.js rehearse [seed]. Real development records need an entry in research/experiments.json; see research/SIZING-DESIGN.md.');
    const {result} = rehearse(arg || 1);
    console.log(markdown(result));
  } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = {NAME, ASSUMPTION, PAIRS, designSha, authorized, frame, run, rehearse, markdown};
