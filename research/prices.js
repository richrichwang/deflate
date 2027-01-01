#!/usr/bin/env node
/* A development-only diagnostic: what if each day's grant payment had been
   worth that day's recorded HNT price, instead of a fixed $2?

     node research/prices.js --panel .cache/dev/panel.json [--date D]

   What it does. It takes the SAME frozen plans as the development comparison
   (made at the fixed $2 planning price, from history that ended two days
   before each decision). It changes nothing about how a plan is made, and no
   price from a scored day ever reaches the planner. Only the replay changes:
   on day d the day's instalment, grant / 14 HNT, is turned into dollars at
   that day's recorded price.

   The price. pipeline/history.json holds one figure per day,
   `median_price_raw`: the median of the HNT price written on that day's
   payment records. It is read here as US dollars per HNT with 8 decimal
   places (195999800 is $1.959998). That reading fits the range of the figures
   but has not been checked against an outside price source. The conversion
   instant is the day itself: a payment for day d uses day d's figure. That
   figure only exists after the day ends, so it is an outcome, not something a
   plan could have known.

   A missing price stays missing. March 29, 2026 has no payment records, so it
   has no price, and any 14-day window that contains it is reported as
   unavailable. No price is filled in, carried over or set to zero.

   This is NOT the primary measure, on development days or on the reserved
   days, and it changes nothing about either. It reads a private panel and
   writes totals only. */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const L = require('./lib.js'), W = require('./walkforward.js'), C = require('./calendar.js'), E = require('./evaluate.js'), D = require('./development.js'), Paired = require('./paired.js');
const M = L.S.model, RAW_PER_DOLLAR = 1e8;

// day -> dollars per HNT, or null where the day has no payment records.
function recorded(file = path.join(__dirname, '..', 'pipeline', 'history.json')) {
  const h = JSON.parse(fs.readFileSync(file, 'utf8')), out = new Map();
  for (const d of [...h.days, ...(h.partial || [])]) out.set(d.day, typeof d.median_price_raw === 'number' && d.median_price_raw > 0 ? d.median_price_raw / RAW_PER_DOLLAR : null);
  return out;
}

// The production ledger (dist/engine.js runSite) with one price per day. There
// is no second ledger here: the engine takes a list of prices. `hnt` is whole HNT.
function runSiteDaily(bytes, hnt, cost, prices) {
  const r = L.S.runSite(bytes, hnt * L.BONES, cost, prices, false);
  return {days: r.days, served: r.served, closed: r.closed, cash: r.cash, paidHnt: r.paidBones / L.BONES};
}

// The daily-price replay of the SAME frozen boards and grants as the fixed-price
// comparison. It has no boards, grants or ledger of its own: research/compare.js
// makes every decision once, writes the private commitment, and replays both
// price paths against it. A scored day with no verified usage source is refused
// there, exactly as the ordinary scorer refuses it. `opt.dir` is the private
// folder for the commitment: required for real history (under .cache/), a
// throwaway temp folder by default for a made-up panel.
function diagnostic(panel, priceOf, config = D.CONFIG, opt = {}) {
  const X = require('./compare.js'), cfg = config.cfg;
  const dir = opt.dir || (panel.kind === 'history' ? null : fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'signal-commitment-')));
  const out = X.run(panel, {config, prices: priceOf, dir}), fixedByDate = new Map(out.primary.dates.map(d => [d.date, d]));
  const dates = out.secondary.dates.map(d => {
    const t = panel.days.indexOf(d.date);
    // The newest price a planner could have had: the last day of its history. Shown for context. The planner does not use it.
    const base = {date: d.date, scored: d.window, priceOnLastHistoryDay: priceOf.get(panel.days[t - 1 - cfg.buffer]) ?? null};
    if (d.state !== 'scored') return {...base, state: 'unavailable', why: d.why};
    return {...base, state: 'replayed', boards: d.boards, minPrice: d.price.min, meanPrice: d.price.mean, maxPrice: d.price.max,
      demandGb: d.demandBytes / 1e9, equalGb: Paired.gb(BigInt(d.baseline.bytes)), candidateGb: Paired.gb(BigInt(d.candidate.bytes)), bytes: d.bytes,
      equalOnline: d.baseline.sitesOpenDay14 / d.boards, candidateOnline: d.candidate.sitesOpenDay14 / d.boards, boardsAhead: d.boardsAhead, boardsBehind: d.boardsBehind,
      sameScheduled: true,                       // compare.js refuses any board whose two plans do not both add up to the budget
      fixedBytes: fixedByDate.get(d.date).bytes};
  });
  const done = dates.filter(d => d.state === 'replayed'), total = done.reduce((a, d) => a + BigInt(d.bytes), 0n), all = [...priceOf.values()].filter(v => v !== null).sort((a, b) => a - b);
  return {report: 'signal-development-prices', measured: panel.kind === 'history', config: {name: config.name, digest: D.digestOf(config), candidate: config.candidate, baseline: config.baseline, planningPrice: cfg.price},
    panel: {kind: panel.kind, range: [panel.days[0], panel.days[panel.days.length - 1]], identity: (panel.provenance || {}).identity ?? null},
    prices: {days: all.length, withoutPrice: [...priceOf].filter(([, v]) => v === null).map(([day]) => day), min: all[0], median: all.length ? (all[(all.length - 1) >> 1] + all[all.length >> 1]) / 2 : null, max: all[all.length - 1],
      below2: all.filter(v => v < 2).length, below1: all.filter(v => v < 1).length, unit: 'US dollars per HNT, read as median_price_raw / 1e8. Not checked against an outside source.'},
    dates, total: {dates: done.length, unavailable: dates.length - done.length, bytes: String(total), ahead: done.filter(d => BigInt(d.bytes) > 0n).length, behind: done.filter(d => BigInt(d.bytes) < 0n).length, level: done.filter(d => BigInt(d.bytes) === 0n).length,
      demandGb: L.sum(done.map(d => d.demandGb)), equalGb: L.sum(done.map(d => d.equalGb)), candidateGb: L.sum(done.map(d => d.candidateGb))},
    // Added 2026-12-31: the same boards under both price paths, on the dates both could be replayed. One commitment covers both.
    commitment: out.commitment, matched: out.matched, arms: {fixed: out.primary.arms, recorded: out.secondary.arms}};
}

const f = (v, d = 2) => v === null || v === undefined ? '–' : Number(v).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const signed = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v), d);
const row = cells => '| ' + cells.join(' | ') + ' |', table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
function markdown(r, fixed = null) {
  const p = r.prices, t = r.total, gb = b => Number(BigInt(b)) / 1e9;
  return ['# Daily-price diagnostic' + (r.generated ? ', ' + r.generated : ''), '',
    r.measured ? '**MEASURED prices and traffic, SIMULATED outcome.** Development days only. A diagnostic, not the primary measure.' : '**SIMULATED.** Invented numbers.', '',
    'The same frozen plans as the development comparison, made at the fixed $' + f(r.config.planningPrice) + ' planning price. Only the replay changes: each day\'s instalment is converted at that day\'s recorded price. No scored day\'s price reaches the planner.',
    'Recorded prices: ' + p.days + ' days, lowest $' + f(p.min, 4) + ', median $' + f(p.median, 4) + ', highest $' + f(p.max, 4) + '. ' + p.below2 + ' of ' + p.days + ' are below $2 and ' + p.below1 + ' are below $1. No price on: ' + (p.withoutPrice.join(', ') || 'none') + '. ' + p.unit, '',
    table(['Decision', 'Scored', 'Price on the last history day', 'Lowest / mean / highest price in the window', 'Demand GB', 'Equal GB', 'Candidate GB', 'Candidate − equal (GB)', 'Boards ahead / behind', 'Online day 14: candidate / equal'],
      r.dates.map(d => d.state === 'replayed' ? [d.date, d.scored.join(' to '), d.priceOnLastHistoryDay === null ? 'none' : '$' + f(d.priceOnLastHistoryDay, 4), '$' + f(d.minPrice, 4) + ' / $' + f(d.meanPrice, 4) + ' / $' + f(d.maxPrice, 4), f(d.demandGb), f(d.equalGb), f(d.candidateGb), signed(gb(d.bytes)), d.boardsAhead + ' / ' + d.boardsBehind, f(d.candidateOnline) + ' / ' + f(d.equalOnline)]
        : [d.date, d.scored.join(' to '), d.priceOnLastHistoryDay === null ? 'none' : '$' + f(d.priceOnLastHistoryDay, 4), 'unavailable', '–', '–', '–', 'unavailable: ' + d.why, '–', '–'])), '',
    'Over the ' + t.dates + ' dates with a full set of prices: candidate minus equal shares **' + signed(gb(t.bytes)) + ' GB**. Dates ahead / level / behind: **' + t.ahead + ' / ' + t.level + ' / ' + t.behind + '**. Equal shares served ' + f(100 * t.equalGb / t.demandGb) + '% of demand and the candidate ' + f(100 * t.candidateGb / t.demandGb) + '%. ' + t.unavailable + ' date(s) unavailable.',
    ...(fixed ? ['For comparison, the same plans on all fifteen dates at a fixed price: ' + signed(fixed.at2) + ' GB at $2.00 (the primary measure) and ' + signed(fixed.at1) + ' GB at $1.00.'] : []),
    'Both plans were sized for $2 a token. At the recorded prices a token bought less, so a plan that hands each site just enough at $2 leaves it short. $1 is not a worst case: ' + p.below1 + ' of ' + p.days + ' recorded days were below it.', ''].join('\n') + '\n';
}

if (require.main === module) {
  try {
    const argv = process.argv.slice(2), at = k => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
    if (!at('--panel')) throw Error('Give --panel, a private development panel');
    const date = at('--date') || new Date().toISOString().slice(0, 10), out = path.resolve(at('--out') || path.join(__dirname, 'reports')), base = path.join(out, date + '-development-prices');
    const r = {...diagnostic(W.loadPanel(JSON.parse(fs.readFileSync(path.resolve(at('--panel')), 'utf8'))), recorded(), D.CONFIG, {dir: at('--commitments') || path.join(__dirname, '..', '.cache', 'dev', 'commitments')}), generated: date};
    const main = path.join(out, date + '-development.json'), dev = fs.existsSync(main) ? JSON.parse(fs.readFileSync(main, 'utf8')) : null;
    const fixed = dev && dev.primary.state === 'complete' ? {at2: Number(BigInt(dev.primary.pooledBytes)) / 1e9, at1: dev.summary.policies[dev.plan.config.candidate].lowestPrice.pooledVsEqualGb} : null;
    for (const [file, body] of [[base + '.json', JSON.stringify(r) + '\n'], [base + '.md', markdown(r, fixed)]]) {
      if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== body) throw Error(path.relative(process.cwd(), file) + ' already exists with different contents. Nothing was written.');
      fs.writeFileSync(file, body);
    }
    console.log('Wrote ' + path.relative(process.cwd(), base) + '.json and .md');
  } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = {RAW_PER_DOLLAR, recorded, runSiteDaily, diagnostic, markdown};
